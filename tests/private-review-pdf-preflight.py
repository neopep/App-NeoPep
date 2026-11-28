#!/usr/bin/env python3
"""Synthetic-only QA for the restricted private PDF preflight."""
import hashlib
import importlib.util
import subprocess
import tempfile
import unittest
from pathlib import Path

root = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("preflight", root / "release/private-human-review/pdf-preflight-candidate.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

def document(catalog=b"", page=b"", extra=()):
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R " + catalog + b" >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Contents 4 0 R " + page + b" >>",
        b"<< /Length 0 >>\nstream\nendstream",
        *extra,
    ]
    raw = b"%PDF-1.4\n"
    positions = []
    for i, obj in enumerate(objects, 1):
        positions.append(len(raw))
        raw += str(i).encode() + b" 0 obj\n" + obj + b"\nendobj\n"
    xref = len(raw)
    raw += b"xref\n0 " + str(len(objects)+1).encode() + b"\n0000000000 65535 f \n"
    for pos in positions:
        raw += ("%010d 00000 n \n" % pos).encode()
    raw += b"trailer\n<< /Size " + str(len(objects)+1).encode() + b" /Root 1 0 R >>\nstartxref\n" + str(xref).encode() + b"\n%%EOF\n"
    return raw

class PreflightTests(unittest.TestCase):
    def test_passive_original_unchanged(self):
        data = document()
        result = mod.preflight(data)
        self.assertEqual(result["sha256"], hashlib.sha256(data).hexdigest())
        self.assertEqual(result["bytes"], len(data))
        self.assertEqual(result["pages"], 1)

    def test_active_or_external_features(self):
        for kwargs in [
            {"catalog": b"/OpenAction 5 0 R", "extra": (b"<< /S /JavaScript /JS () >>",)},
            {"catalog": b"/Open#41ction 5 0 R", "extra": (b"<< /S /Launch >>",)},
            {"catalog": b"/Names << /EmbeddedFiles << /Names [] >> >>"},
            {"catalog": b"/AcroForm << /Fields [] >>"},
            {"page": b"/Annots []"},
            {"page": b"/AA << >>"},
            {"extra": (b"<< /Type /Filespec /F (fictional.txt) >>",)},
        ]:
            with self.subTest(kwargs=kwargs), self.assertRaises(mod.Rejected):
                mod.preflight(document(**kwargs))

    def test_malformed_and_limits(self):
        for data in [b"not a PDF", b"%PDF-1.4\n%%EOF", document()[:-8],
                     b"%PDF-1.4\n"+b" "*mod.MAX_INPUT+b"%%EOF"]:
            with self.subTest(length=len(data)), self.assertRaises(mod.Rejected):
                mod.preflight(data)
        data = document()
        self.assertRaises(mod.Rejected, mod.preflight, data.replace(b"startxref\n", b"startxref\n999999"))

    def test_encrypted(self):
        with tempfile.TemporaryDirectory() as tmp:
            original = Path(tmp)/"original.pdf"
            target = Path(tmp)/"encrypted.pdf"
            original.write_bytes(document())
            subprocess.run([mod.QPDF, "--encrypt", "synthetic", "synthetic-owner", "256",
                            "--", str(original), str(target)], check=True, timeout=10)
            with self.assertRaises(mod.Rejected):
                mod.preflight(target.read_bytes())

    def test_unknown_schema_fails_closed(self):
        with self.assertRaises(mod.Rejected):
            mod.inspect_report({})
        with self.assertRaises(mod.Rejected):
            mod.inspect_report({"version":2,"encrypt":{"encrypted":False},"pages":[],"qpdf":[]})

if __name__ == "__main__":
    unittest.main(verbosity=2)
