#!/usr/bin/env python3
"""Candidate PDF preflight for isolated QA. Not a deployed upload endpoint.

qpdf is a structural parser, not an antivirus. Never open accepted originals
in a browser solely on the strength of this check. Production must run the
parser in a networkless, nonprivileged, separately isolated process.
"""
import hashlib
import json
import os
import re
import resource
import subprocess
import tempfile
from pathlib import Path

MAX_INPUT = 2 * 1024 * 1024
MAX_JSON = 16 * 1024 * 1024
MAX_PAGES = 100
MAX_OBJECTS = 10000
MAX_NODES = 150000
MAX_DEPTH = 80
QPDF = "/usr/bin/qpdf"
BLOCKED_KEYS = {
    "/A", "/AA", "/OpenAction", "/JS", "/JavaScript", "/Names", "/Annots",
    "/AcroForm", "/XFA", "/EmbeddedFiles", "/EmbeddedFile", "/EF", "/AF",
    "/Collection", "/RichMedia", "/3D", "/Movie", "/Sound", "/Launch",
    "/URI", "/F", "/FFilter", "/FDecodeParms", "/Encrypt", "/Prev",
    "/XRefStm", "/Alternates", "/Rendition", "/SpiderInfo", "/PieceInfo",
}
BLOCKED_NAMES = {
    "/Action", "/JavaScript", "/Launch", "/URI", "/GoToR", "/GoToE",
    "/SubmitForm", "/ImportData", "/Rendition", "/RichMedia", "/Movie",
    "/Sound", "/3D", "/Filespec", "/EmbeddedFile", "/FileAttachment",
    "/Screen", "/Widget", "/Crypt", "/JBIG2Decode",
}

class Rejected(ValueError):
    """Generic controlled rejection; never return parser output or user content."""

def restrict():
    # Linux QA worker only; production must add a real network/filesystem sandbox.
    resource.setrlimit(resource.RLIMIT_CPU, (5, 6))
    resource.setrlimit(resource.RLIMIT_AS, (384 * 1024 * 1024,) * 2)
    resource.setrlimit(resource.RLIMIT_FSIZE, (MAX_JSON,) * 2)
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))

def run(args, directory):
    with tempfile.TemporaryFile(dir=directory) as output:
        try:
            result = subprocess.run(
                [QPDF, *args], cwd=directory, stdin=subprocess.DEVNULL,
                stdout=output, stderr=subprocess.DEVNULL, timeout=10,
                env={"PATH": "/usr/bin:/bin", "LANG": "C"},
                preexec_fn=restrict, check=False,
            )
        except (OSError, subprocess.TimeoutExpired, subprocess.SubprocessError):
            raise Rejected("parser_unavailable_or_limit") from None
        if result.returncode != 0:
            raise Rejected("pdf_structure_or_limit")
        output.seek(0)
        data = output.read(MAX_JSON + 1)
        if len(data) > MAX_JSON:
            raise Rejected("parser_output_limit")
        return data

def pdf_name(value):
    # qpdf JSON distinguishes PDF names (/) from PDF strings (u: or b:).
    # Normalize escaped names defensively even if the parser already decoded them.
    return re.sub(r"#([0-9a-fA-F]{2})", lambda m: chr(int(m[1], 16)), value)

def inspect_report(report):
    if not isinstance(report, dict) or report.get("version") != 2:
        raise Rejected("unknown_parser_schema")
    enc = report.get("encrypt")
    pages = report.get("pages")
    objects = report.get("qpdf")
    if not isinstance(enc, dict) or enc.get("encrypted") is not False:
        raise Rejected("encrypted_or_unknown")
    if not isinstance(pages, list) or not 1 <= len(pages) <= MAX_PAGES:
        raise Rejected("page_limit")
    if not isinstance(objects, list) or len(objects) != 2 or not isinstance(objects[1], dict):
        raise Rejected("unknown_object_schema")
    entries = objects[1]
    if "trailer" not in entries or len(entries) > MAX_OBJECTS + 1:
        raise Rejected("object_limit")
    stack = [(entries, 0)]
    count = 0
    while stack:
        node, depth = stack.pop()
        count += 1
        if count > MAX_NODES or depth > MAX_DEPTH:
            raise Rejected("complexity_limit")
        if isinstance(node, dict):
            for key, value in node.items():
                if key.startswith("/") and pdf_name(key) in BLOCKED_KEYS:
                    raise Rejected("unsupported_pdf_feature")
                stack.append((value, depth + 1))
        elif isinstance(node, list):
            stack.extend((value, depth + 1) for value in node)
        elif isinstance(node, str) and node.startswith("/") and pdf_name(node) in BLOCKED_NAMES:
            raise Rejected("unsupported_pdf_feature")
    return len(pages)

def preflight(data):
    if not isinstance(data, bytes) or not 8 <= len(data) <= MAX_INPUT:
        raise Rejected("size_limit")
    if not re.match(rb"%PDF-1\.[0-7](?:\r\n|\r|\n)", data) and not re.match(rb"%PDF-2\.0(?:\r\n|\r|\n)", data):
        raise Rejected("invalid_header")
    if not data.rstrip(b"\x00\t\n\f\r ").endswith(b"%%EOF"):
        raise Rejected("invalid_end_marker")
    # Fixed temporary names; never accept paths or command arguments from clients.
    with tempfile.TemporaryDirectory(prefix="neo-pdf-qa-") as tmp:
        path = Path(tmp) / "input.pdf"
        path.write_bytes(data)
        raw = run(["--json=2", "--json-key=qpdf", "--json-key=pages",
                   "--json-key=encrypt", "--json-stream-data=none", "input.pdf"], tmp)
        try:
            report = json.loads(raw)
        except (ValueError, RecursionError):
            raise Rejected("invalid_parser_report") from None
        pages = inspect_report(report)
        run(["--check", "input.pdf"], tmp)
    return {"sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data),
            "pages": pages, "profile": "private-review-pdf-preflight-v1"}
