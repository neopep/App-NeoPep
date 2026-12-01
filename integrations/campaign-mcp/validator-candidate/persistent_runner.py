"""Host-only candidate: isolated ephemeral parser and persistent ClamD.
Not wired to the live gateway. No upload authorization is granted by this module.
"""
import datetime as dt
import hashlib
import json
import re
import subprocess
import time
import uuid

from gateway import LIMITS, POLICY

# Only the scanner client runs here; the untrusted format parser remains in
# a separate disposable container. VERSION is read directly from the daemon
# (no clamdscan fallback to the signature files on disk).
CLIENT = r"""
import socket, struct, sys
def request(command, data=None):
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as s:
        s.settimeout(7)
        s.connect('/tmp/clamd.sock')
        s.sendall(command)
        if data is not None:
            for i in range(0,len(data),65536):
                chunk=data[i:i+65536]
                s.sendall(struct.pack('!I',len(chunk))+chunk)
            s.sendall(struct.pack('!I',0))
        response=bytearray()
        while len(response)<512:
            b=s.recv(1)
            if not b: raise RuntimeError('incomplete response')
            if b==b'\0': return bytes(response).decode('ascii')
            response.extend(b)
        raise RuntimeError('response too large')
data=sys.stdin.buffer.read(5242881)
if not 0<len(data)<=5242880: raise RuntimeError('size')
if request(b'zPING\0')!='PONG': raise RuntimeError('unavailable')
before=request(b'zVERSION\0')
result=request(b'zINSTREAM\0',data)
after=request(b'zVERSION\0')
import json
print(json.dumps({'before':before,'after':after,'result':result}))
"""

def fresh_version(value, now):
    if not isinstance(value,str): return False
    m=re.fullmatch(r'ClamAV [0-9]+\.[0-9]+\.[0-9]+/(\d+)/([A-Za-z]{3} [A-Za-z]{3} +\d{1,2} \d{2}:\d{2}:\d{2} \d{4})',value)
    if not m or int(m[1])<=0: return False
    try:
        # ClamAV reports the daily signature build time. Require a UTC
        # container and reject unknown timestamp formats.
        stamp=dt.datetime.strptime(m[2],'%a %b %d %H:%M:%S %Y').replace(tzinfo=dt.timezone.utc)
        age=(now-stamp).total_seconds()
        return -300<=age<=172800
    except ValueError:
        return False

def checked_scan(response, now):
    if not isinstance(response,dict) or set(response)!={'before','after','result'}:
        return False
    return (response['result']=='stream: OK' and response['before']==response['after']
            and fresh_version(response['before'],now))

def candidate_receipt(image, scanner_id, mime, data, run=subprocess.run):
    if (not re.fullmatch(r'sha256:[a-f0-9]{64}',image)
        or not re.fullmatch(r'[a-f0-9]{64}',scanner_id)
        or mime not in LIMITS or not isinstance(data,bytes)
        or not 0<len(data)<=LIMITS[mime]):
        return None
    name='neo-parser-'+uuid.uuid4().hex
    end=time.monotonic()+12
    expected={'policy':POLICY,'mime':mime,'size':len(data),
              'sha256':hashlib.sha256(data).hexdigest(),'fullParse':True,
              'valid':False,'contentSafety':False}
    def remaining(limit):
        left=end-time.monotonic()
        if left<=0: raise TimeoutError()
        return min(left,limit)
    try:
        p=run(['docker','run','--rm','-i','--pull=never','--name',name,
               '--network=none','--read-only','--cap-drop=ALL',
               '--security-opt=no-new-privileges','--memory=768m','--memory-swap=768m',
               '--cpus=1','--pids-limit=64','--user=65532:65532','--log-driver=none',
               '--tmpfs','/tmp:rw,noexec,nosuid,nodev,size=64m',
               '--entrypoint','/usr/bin/python3',image,'/opt/neo/validator.py',mime],
              input=data,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
              timeout=remaining(12),check=False)
        if p.returncode or len(p.stdout)>2048: return None
        receipt=json.loads(p.stdout)
        if not isinstance(receipt,dict) or any(receipt.get(k)!=v for k,v in expected.items()): return None
        s=run(['docker','exec','-i','--user','65532:65532',scanner_id,
               '/usr/bin/python3','-c',CLIENT],input=data,stdout=subprocess.PIPE,
              stderr=subprocess.DEVNULL,timeout=remaining(8),check=False)
        if s.returncode or len(s.stdout)>2048: return None
        if not checked_scan(json.loads(s.stdout),dt.datetime.now(dt.timezone.utc)): return None
        # Internal candidate result only. No change to the live gateway.
        return {**expected,'valid':True,'contentSafety':True}
    except (OSError,ValueError,TypeError,TimeoutError,subprocess.TimeoutExpired):
        return None
    finally:
        try:
            run(['docker','rm','-f',name],stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,timeout=2,check=False)
        except (OSError,subprocess.TimeoutExpired):
            pass
