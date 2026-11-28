#!/usr/bin/env python3
"""QA only: run synthetic PDFs in a one-shot, networkless Docker container."""
import hashlib
import importlib.util
import json
import subprocess
import unittest
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("fixtures", ROOT / "tests/private-review-pdf-preflight.py")
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)
IMAGE = "neopep-pdf-worker:qa"
FLAGS = [
    "--rm", "--pull=never", "--network=none", "--read-only",
    "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=32m,mode=1777",
    "--user=65532:65532", "--cap-drop=ALL",
    "--security-opt=no-new-privileges", "--pids-limit=32",
    "--memory=512m", "--memory-swap=512m", "--cpus=1",
    "--ulimit=nofile=64:64", "--log-driver=none",
]

def run(data=b"", probe=None):
    name = "neo-pdf-ci-" + uuid.uuid4().hex
    args = ["docker", "run", *FLAGS, "--name", name, "-i"]
    if probe is not None:
        args += ["--entrypoint", "/usr/bin/python3"]
    args += [IMAGE]
    if probe is not None:
        args += ["-c", probe]
    try:
        # Only synthetic input and the reviewed QA image are used here.
        # Production requires an independently bounded output broker.
        return subprocess.run(args, input=data, capture_output=True, timeout=35, check=False)
    finally:
        subprocess.run(["docker", "rm", "-f", name], stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL, timeout=10, check=False)

class WorkerTests(unittest.TestCase):
    def test_passive(self):
        data = fixture.document()
        r = run(data)
        self.assertEqual(r.returncode, 0, r.stderr.decode(errors="replace"))
        self.assertLess(len(r.stdout), 1024)
        obj = json.loads(r.stdout)
        self.assertEqual(obj, {"ok":True,"sha256":hashlib.sha256(data).hexdigest(),
            "bytes":len(data),"pages":1,"profile":"private-review-pdf-preflight-v1"})

    def test_reject(self):
        for data in [
            b"not a PDF",
            fixture.document(catalog=b"/OpenAction 5 0 R", extra=(b"<< /S /JavaScript /JS () >>",)),
            fixture.document(catalog=b"/AcroForm << /Fields [] >>"),
            b"%PDF-1.4\n"+b" "*(2*1024*1024)+b"%%EOF",
        ]:
            with self.subTest(length=len(data)):
                r = run(data)
                self.assertEqual(r.returncode, 2)
                self.assertEqual(json.loads(r.stdout), {"ok":False,"error":"pdf_rejected"})

    def test_isolation(self):
        probe = """
import os
from pathlib import Path
assert os.getuid()==65532
status=Path('/proc/self/status').read_text()
assert 'CapEff:\\t0000000000000000' in status
assert 'NoNewPrivs:\\t1' in status
assert len(Path('/proc/net/route').read_text().splitlines())==1
mounts=[line.split() for line in Path('/proc/mounts').read_text().splitlines()]
assert any(m[1]=='/' and 'ro' in m[3].split(',') for m in mounts)
assert any(m[1]=='/tmp' and all(x in m[3].split(',') for x in ['rw','noexec','nosuid','nodev']) for m in mounts)
assert not Path('/var/run/docker.sock').exists()
assert not any(k.startswith(('SUPABASE','VERCEL','GITHUB','NEO_AUTH')) for k in os.environ)
Path('/tmp/probe').write_text('synthetic')
assert Path('/tmp/probe').read_text()=='synthetic'
print('PASS')
"""
        r=run(probe=probe)
        self.assertEqual(r.returncode,0,r.stderr.decode(errors="replace"))
        self.assertEqual(r.stdout.strip(),b"PASS")

if __name__ == "__main__":
    unittest.main(verbosity=2)
