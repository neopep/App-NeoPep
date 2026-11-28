"""QA of the actual local Docker worker transport, using only synthetic data."""
import asyncio
import hashlib
import importlib.util
import subprocess
import tempfile
import unittest
import sys
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,ROOT/path)
    module=importlib.util.module_from_spec(spec)
    sys.modules[name]=module
    spec.loader.exec_module(module)
    return module

host=load("host","release/private-human-review/pdf-local-worker-host.py")
broker=load("broker","release/private-human-review/pdf-broker-candidate.py")
fixture=load("fixture","tests/private-review-pdf-preflight.py")

def image_id(tag):
    return subprocess.check_output(["docker","image","inspect","--format","{{.Id}}",tag],
        text=True,timeout=10).strip()

class Tests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.tmp_path=Path(self.tmp.name)
        self.tmp_path.chmod(0o755)
        self.h=host.LocalWorkerHost(image_id("neopep-pdf-worker:qa"),
            image_id("neopep-pdf-malware:qa"),self.tmp_path)

    async def test_real_structural_transport(self):
        data=fixture.document()
        r=await self.h.inspect(data)
        self.assertTrue(r["ok"])
        self.assertEqual(r["sha256"],hashlib.sha256(data).hexdigest())
        self.assertEqual(r["bytes"],len(data))

    async def test_missing_signatures_no_archive(self):
        data=fixture.document()
        async def auth(_):
            return broker.Principal("10000000-0000-4000-8000-000000000001",
                "20000000-0000-4000-8000-000000000001")
        calls=[]
        async def archive(*args):
            calls.append(args)
            raise AssertionError("unexpected archive")
        async def body():
            yield data
        b=broker.PdfBroker(auth,self.h.inspect,self.h.scan,archive,timeout=60)
        with self.assertRaises(broker.Denied):
            await b.archive_pdf("synthetic",body(),title="Fixture",request_id="40000000-0000-4000-8000-000000000001")
        self.assertEqual(calls,[])
        # Check scanner rejects explicitly, not solely the surrounding broker.
        with self.assertRaises(host.WorkerRejected):
            await self.h.scan(data)

    async def test_bounded_worker_output(self):
        r=asyncio.StreamReader()
        r.feed_data(b"x"*(host.MAX_OUTPUT+1))
        r.feed_eof()
        with self.assertRaisesRegex(host.WorkerRejected,"worker_output_limit"):
            await host.bounded_read(r,host.MAX_OUTPUT)

    async def test_rejects_mutable_image_tag(self):
        with self.assertRaises(ValueError):
            host.LocalWorkerHost("neopep-pdf-worker:qa",self.h.images["scan"],self.tmp_path)

if __name__=="__main__":
    unittest.main(verbosity=2)
