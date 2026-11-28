"""Dedicated worker-host adapter, not for Vercel/Edge or a public web process.

Only a trusted local host operator may configure images and signature directory.
No Docker socket may be mounted into a web-facing process. The runner itself
must be restricted to the dedicated host; a future authenticated broker transport
is still required. Images are immutable local image IDs, not mutable tags.
"""
import asyncio
import json
import re
import uuid
from pathlib import Path

MAX_BYTES=2*1024*1024
MAX_OUTPUT=4096
DOCKER="/usr/bin/docker"
IMAGE_ID=re.compile(r"sha256:[a-f0-9]{64}\Z")

class WorkerRejected(ValueError):
    pass

async def bounded_read(reader,limit):
    buf=bytearray()
    while True:
        chunk=await reader.read(min(4096,limit+1-len(buf)))
        if not chunk:
            return bytes(buf)
        buf.extend(chunk)
        if len(buf)>limit:
            raise WorkerRejected("worker_output_limit")

async def feed(writer,data):
    try:
        for offset in range(0,len(data),65536):
            writer.write(data[offset:offset+65536])
            await writer.drain()
    except (BrokenPipeError,ConnectionResetError):
        pass
    finally:
        writer.close()

class LocalWorkerHost:
    def __init__(self,structural_image,scanner_image,signature_dir):
        if not all(isinstance(i,str) and IMAGE_ID.fullmatch(i) for i in (structural_image,scanner_image)):
            raise ValueError("immutable local image IDs required")
        path=Path(signature_dir).resolve(strict=True)
        if not path.is_dir() or path==Path("/") or any(c in str(path) for c in ",\n\r"):
            raise ValueError("invalid signature directory")
        self.images={"inspect":structural_image,"scan":scanner_image}
        self.signature_dir=str(path)
        self.slots=asyncio.BoundedSemaphore(1)

    def args(self,kind,name):
        if kind not in self.images or not re.fullmatch(r"neo-review-[a-f0-9]{32}",name):
            raise ValueError("invalid worker")
        memory="512m" if kind=="inspect" else "3g"
        flags=[DOCKER,"run","--rm","--pull=never","--network=none","--read-only",
            "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=128m,mode=1777",
            "--user=65532:65532","--cap-drop=ALL","--security-opt=no-new-privileges",
            "--pids-limit=32","--memory="+memory,"--memory-swap="+memory,
            "--cpus=1","--ulimit=nofile=64:64","--log-driver=none","--name",name,"-i"]
        if kind=="scan":
            flags+=["--mount","type=bind,src="+self.signature_dir+",dst=/opt/clamav-signatures,readonly"]
        return flags+[self.images[kind]]

    async def inspect(self,data):
        return await self.run("inspect",data)

    async def scan(self,data):
        return await self.run("scan",data)

    async def run(self,kind,data):
        if not isinstance(data,bytes) or not 8<=len(data)<=MAX_BYTES:
            raise WorkerRejected("size_limit")
        if self.slots.locked():
            raise WorkerRejected("worker_busy")
        async with self.slots:
            name="neo-review-"+uuid.uuid4().hex
            proc=None
            tasks=[]
            try:
                proc=await asyncio.create_subprocess_exec(*self.args(kind,name),
                    stdin=asyncio.subprocess.PIPE,stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.PIPE)
                tasks=[asyncio.create_task(c) for c in (
                    feed(proc.stdin,data),bounded_read(proc.stdout,MAX_OUTPUT),
                    bounded_read(proc.stderr,MAX_OUTPUT),proc.wait())]
                _,out,err,code=await asyncio.wait_for(asyncio.gather(*tasks),40)
                if code!=0 or err:
                    raise WorkerRejected("worker_rejected")
                try:
                    result=json.loads(out)
                except (ValueError,UnicodeError,RecursionError):
                    raise WorkerRejected("invalid_worker_report") from None
                if not isinstance(result,dict):
                    raise WorkerRejected("invalid_worker_report")
                return result
            except (OSError,asyncio.TimeoutError):
                raise WorkerRejected("worker_unavailable") from None
            finally:
                for task in tasks:
                    if not task.done():task.cancel()
                if tasks:
                    await asyncio.gather(*tasks,return_exceptions=True)
                if proc is not None and proc.returncode is None:
                    try:proc.kill()
                    except ProcessLookupError:pass
                if proc is not None:
                    await proc.wait()
                # Always remove by our server-generated name, even if Docker CLI died.
                # If cleanup cannot be confirmed, fail closed; host needs an orphan reaper.
                try:
                    cleanup=await asyncio.create_subprocess_exec(DOCKER,"rm","-f",name,
                        stdout=asyncio.subprocess.DEVNULL,stderr=asyncio.subprocess.DEVNULL)
                    try:await asyncio.wait_for(cleanup.wait(),10)
                    except asyncio.TimeoutError:
                        cleanup.kill()
                        await cleanup.wait()
                        raise WorkerRejected("worker_cleanup_unconfirmed") from None
                    # --rm may already have removed the container. Verify absence explicitly.
                    probe=await asyncio.create_subprocess_exec(DOCKER,"ps","-aq","--filter","name=^/"+name+"$",
                        stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.DEVNULL)
                    try:
                        found=await asyncio.wait_for(bounded_read(probe.stdout,MAX_OUTPUT),5)
                        code=await asyncio.wait_for(probe.wait(),5)
                    finally:
                        if probe.returncode is None:
                            probe.kill()
                            await probe.wait()
                    if code!=0 or found.strip():
                        raise WorkerRejected("worker_cleanup_unconfirmed")
                except (OSError,asyncio.TimeoutError):
                    raise WorkerRejected("worker_cleanup_unconfirmed") from None
