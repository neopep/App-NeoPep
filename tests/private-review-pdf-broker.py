"""Broker contract tests, synthetic data and simulated trusted adapters only."""
import asyncio
import hashlib
import importlib.util
import unittest
import sys
from pathlib import Path

root=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("pdf_broker",root/"release/private-human-review/pdf-broker-candidate.py")
m=importlib.util.module_from_spec(spec)
sys.modules[spec.name]=m
spec.loader.exec_module(m)

A=m.Principal("10000000-0000-4000-8000-000000000001","20000000-0000-4000-8000-000000000001")
B=m.Principal(A.user_id,"20000000-0000-4000-8000-000000000002")
DOC="30000000-0000-4000-8000-000000000001"
REQUEST="40000000-0000-4000-8000-000000000001"
DATA=b"%PDF-1.4\nsynthetic test bytes"
HASH=hashlib.sha256(DATA).hexdigest()

async def stream(data=DATA):
    yield data[:8]
    yield data[8:]

class Tests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.events=[]
        self.principal=A
        self.report={"ok":True,"profile":m.PROFILE,"bytes":len(DATA),"pages":1,"sha256":HASH}
        self.scan={"profile":m.SCAN_PROFILE,"clean":True,"signatures_current":True,"sha256":HASH}
        self.receipt={"id":DOC,"hash":HASH,"version":"1"}
        async def auth(_):
            self.events.append("auth")
            return self.principal
        async def inspect(data):
            self.events.append("inspect")
            self.assertEqual(data,DATA)
            return self.report
        async def scan(data):
            self.events.append("scan")
            self.assertEqual(data,DATA)
            return self.scan
        async def archive(principal,data,digest,title,document_id,expected,request_id,structure,malware):
            self.events.append("archive")
            self.assertEqual((principal,data,digest),(A,DATA,HASH))
            self.assertEqual(title,"Teste")
            self.assertEqual(request_id,REQUEST)
            self.assertEqual(structure,self.report)
            self.assertEqual(malware,self.scan)
            return self.receipt
        self.b=m.PdfBroker(auth,inspect,scan,archive,concurrency=1,timeout=1)

    async def submit(self,body=None,**kw):
        return await self.b.archive_pdf("fake",stream() if body is None else body,title="Teste",request_id=REQUEST,**kw)

    async def test_success_exact_bytes(self):
        self.assertEqual(await self.submit(),self.receipt)
        self.assertEqual(self.events,["auth","inspect","scan","auth","archive"])

    async def test_rpc_mapping_and_same_request_on_retry(self):
        import base64
        calls=[]
        async def rpc(name,payload):
            calls.append((name,payload))
            return self.receipt
        self.b.archive=m.ArchiveRpcAdapter(rpc)
        self.report["untrusted_extra"]="not forwarded"
        self.scan["untrusted_extra"]="not forwarded"
        await self.submit()
        await self.submit()
        self.assertEqual(calls[0],calls[1])
        name,payload=calls[0]
        self.assertEqual(name,"neo_private_review_archive_validated_pdf")
        self.assertEqual(payload["p_actor"],A.user_id)
        self.assertEqual(payload["p_session"],A.session_id)
        self.assertEqual(payload["p_request"],REQUEST)
        self.assertEqual(payload["p_expected"],"0")
        self.assertEqual(base64.b64decode(payload["p_base64"]),DATA)
        self.assertEqual(payload["p_structure"]["sha256"],HASH)
        self.assertEqual(payload["p_scan"]["sha256"],HASH)
        self.assertNotIn("untrusted_extra",payload["p_structure"])
        self.assertNotIn("untrusted_extra",payload["p_scan"])

    async def test_unauthorized_does_not_read_body(self):
        self.principal=None
        async def never():
            self.fail("body read before authorization")
            yield b""
        with self.assertRaisesRegex(m.Denied,"not_authorized"):
            await self.submit(never())
        self.assertEqual(self.events,["auth"])

    async def test_bounds(self):
        with self.assertRaisesRegex(m.Denied,"size_limit"):
            await self.submit(stream(b"x"*(m.MAX_BYTES+1)))
        with self.assertRaisesRegex(m.Denied,"invalid_version"):
            await self.submit(document_id=DOC,expected=0)
        self.assertNotIn("archive",self.events)

    async def test_rejects_structure_or_wrong_hash(self):
        for bad in [{"ok":False},{"sha256":"b"*64},{"pages":101},{"bytes":len(DATA)+1},{"profile":"unknown"}]:
            self.report={"ok":True,"profile":m.PROFILE,"bytes":len(DATA),"pages":1,"sha256":HASH,**bad}
            with self.assertRaisesRegex(m.Denied,"structural_rejection"):
                await self.submit()
        self.assertNotIn("scan",self.events)
        self.assertNotIn("archive",self.events)

    async def test_malware_fails_closed(self):
        for bad in [{"clean":False},{"signatures_current":False},{"sha256":"b"*64},{"profile":"unknown"}]:
            self.scan={"profile":m.SCAN_PROFILE,"clean":True,"signatures_current":True,"sha256":HASH,**bad}
            with self.assertRaisesRegex(m.Denied,"malware_rejection"):
                await self.submit()
        self.assertNotIn("archive",self.events)

    async def test_session_change(self):
        async def scan(data):
            self.principal=B
            return self.scan
        self.b.scan=scan
        with self.assertRaisesRegex(m.Denied,"session_changed"):
            await self.submit()
        self.assertNotIn("archive",self.events)

    async def test_wrong_receipt(self):
        self.receipt["hash"]="b"*64
        with self.assertRaisesRegex(m.Denied,"archive_unconfirmed"):
            await self.submit()

    async def test_timeout_and_busy(self):
        entered=asyncio.Event()
        async def inspect(_):
            entered.set()
            await asyncio.Event().wait()
        self.b.inspect=inspect
        task=asyncio.create_task(self.submit())
        await entered.wait()
        with self.assertRaisesRegex(m.Denied,"busy"):
            await self.submit()
        with self.assertRaisesRegex(m.Denied,"timeout"):
            await task
        self.assertNotIn("archive",self.events)
        self.assertFalse(self.b.slots.locked())

if __name__=="__main__":
    unittest.main(verbosity=2)
