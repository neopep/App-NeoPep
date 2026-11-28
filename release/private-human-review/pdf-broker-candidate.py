"""Private PDF broker candidate. No HTTP listener, credentials, or production adapters.
All adapters must be trusted server-side implementations; never accept them from a client.
The archive adapter MUST validate session, permissions, retention, exact bytes and version
atomically at persistence. A second broker authorization alone is not a transaction lock.
"""
import asyncio
import base64
import hashlib
import hmac
import re
import uuid
from dataclasses import dataclass

MAX_BYTES = 2 * 1024 * 1024
PROFILE = "private-review-pdf-preflight-v1"
SCAN_PROFILE = "private-review-malware-v1"
MAX_VERSION = 2**63 - 1

class Denied(ValueError):
    pass

@dataclass(frozen=True)
class Principal:
    user_id: str
    session_id: str

def valid_uuid(value):
    try:
        return isinstance(value, str) and str(uuid.UUID(value)) == value
    except (ValueError, TypeError, AttributeError):
        return False

def valid_principal(value):
    return isinstance(value, Principal) and valid_uuid(value.user_id) and valid_uuid(value.session_id)

class PdfBroker:
    """Bounded orchestrator for a dedicated trusted server process.
    Body must be an async iterator from a size-limited HTTP route, not prebuffered JSON.
    Adapters are async, enforce their own limits and do not log sensitive input.
    """
    def __init__(self, authorize, inspect, scan, archive, *, concurrency=2, timeout=30):
        if type(concurrency) is not int or not 1 <= concurrency <= 8 or not 1 <= timeout <= 60:
            raise ValueError("invalid limits")
        self.authorize, self.inspect, self.scan, self.archive = authorize, inspect, scan, archive
        self.slots = asyncio.BoundedSemaphore(concurrency)
        self.timeout = timeout

    async def archive_pdf(self, credential, body, *, title, request_id, document_id=None, expected=0):
        if not valid_uuid(request_id):
            raise Denied("invalid_request_id")
        if not isinstance(title,str) or not 1 <= len(title.strip()) <= 120 or any(ord(c)<32 for c in title):
            raise Denied("invalid_title")
        if type(expected) is not int or not 0 <= expected <= MAX_VERSION:
            raise Denied("invalid_version")
        if (document_id is None and expected != 0) or (document_id is not None and (not valid_uuid(document_id) or expected == 0)):
            raise Denied("invalid_version")
        # Fail fast, no unbounded queue. Single event loop; no await between check/acquire.
        if self.slots.locked():
            raise Denied("busy")
        async with self.slots:
            try:
                return await asyncio.wait_for(self._run(credential,body,title.strip(),document_id,expected,request_id),self.timeout)
            except asyncio.TimeoutError:
                raise Denied("timeout_or_unconfirmed_archive") from None
            except Denied:
                raise
            except Exception:
                raise Denied("operation_unavailable_or_unconfirmed") from None

    async def _run(self,credential,body,title,document_id,expected,request_id):
        principal=await self.authorize(credential)
        if not valid_principal(principal):
            raise Denied("not_authorized")
        buf=bytearray()
        async for chunk in body:
            if not isinstance(chunk,bytes) or len(chunk)>MAX_BYTES-len(buf):
                raise Denied("size_limit")
            buf.extend(chunk)
        data=bytes(buf)
        if not 8 <= len(data) <= MAX_BYTES:
            raise Denied("size_limit")
        digest=hashlib.sha256(data).hexdigest()
        report=await self.inspect(data)
        if (not isinstance(report,dict) or report.get("ok") is not True or report.get("profile")!=PROFILE
            or type(report.get("bytes")) is not int or report["bytes"]!=len(data)
            or type(report.get("pages")) is not int or not 1<=report["pages"]<=100
            or not isinstance(report.get("sha256"),str) or not hmac.compare_digest(report["sha256"],digest)):
            raise Denied("structural_rejection")
        scan=await self.scan(data)
        # A scanner error, outdated/missing signatures, timeout or unknown result must be denied.
        # The trusted scanner adapter owns freshness checks and binds its result to input bytes.
        if (not isinstance(scan,dict) or scan.get("profile")!=SCAN_PROFILE
            or scan.get("clean") is not True or scan.get("signatures_current") is not True
            or not isinstance(scan.get("sha256"),str) or not hmac.compare_digest(scan["sha256"],digest)):
            raise Denied("malware_rejection")
        if await self.authorize(credential)!=principal:
            raise Denied("session_changed")
        # Only validated, whitelisted report fields reach the trusted SQL adapter.
        structure={k:report[k] for k in ("ok","profile","bytes","pages","sha256")}
        malware={k:scan[k] for k in ("profile","clean","signatures_current","sha256")}
        receipt=await self.archive(principal,data,digest,title,document_id,expected,request_id,structure,malware)
        if (not isinstance(receipt,dict) or not valid_uuid(receipt.get("id"))
            or (document_id is not None and receipt["id"]!=document_id)
            or receipt.get("hash")!=digest or not isinstance(receipt.get("version"),str)
            or re.fullmatch(r"[1-9][0-9]{0,18}",receipt["version"]) is None
            or int(receipt["version"])>MAX_VERSION
            or int(receipt["version"]) not in ({1} if document_id is None else {expected,expected+1})):
            raise Denied("archive_unconfirmed")
        return {"id":receipt["id"],"hash":digest,"version":receipt["version"]}


class ArchiveRpcAdapter:
    """Maps the trusted broker result to the exact dormant SQL RPC.
    rpc is a server-only transport with bounded response, authenticated service
    credentials and strict environment selection. Never expose this adapter
    or its credential to the browser or isolated workers. No automatic retry.
    """
    def __init__(self,rpc):
        self.rpc=rpc

    async def __call__(self,principal,data,digest,title,document_id,expected,request_id,structure,malware):
        if not valid_principal(principal) or not valid_uuid(request_id):
            raise Denied("invalid_archive_identity")
        if not isinstance(data,bytes) or not 8<=len(data)<=MAX_BYTES or hashlib.sha256(data).hexdigest()!=digest:
            raise Denied("invalid_archive_bytes")
        return await self.rpc("neo_private_review_archive_validated_pdf",{
            "p_actor":principal.user_id,"p_session":principal.session_id,
            "p_request":request_id,"p_id":document_id,"p_expected":str(expected),
            "p_title":title,"p_base64":base64.b64encode(data).decode("ascii"),
            "p_structure":structure,"p_scan":malware
        })
