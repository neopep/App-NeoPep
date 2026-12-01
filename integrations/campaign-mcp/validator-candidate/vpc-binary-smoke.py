"""Private VPC acceptance, only pre-generated synthetic fixtures. Never changes live gateway."""
import hashlib
import http.client
import json
import os
from pathlib import Path
import runpy
import re
import tempfile
import secrets
import signal
import socket
import subprocess
import threading
import time

import host_smoke
from candidate_service import SCANNER, SCANNER_IMAGE, docker, scanner_ready
from operational_gateway import BoundedServer, make_operational_handler
from persistent_gateway import bounded_run
from persistent_runner import candidate_receipt

ROOT=Path(__file__).resolve().parent
R2='sha256:973fc05933a3c88cdd34d26f939f4b42a9001e373f370a972f792895af22229f'
ORIGIN_PORT=8791
DEV_PORT=8792

def require(ok,message):
    if not ok:
        raise RuntimeError(message)

def rootless_run(args,**kwargs):
    require(args[0]=='docker','unexpected runtime')
    return bounded_run(['docker','--context','rootless',*args[1:]],**kwargs)

def request(port,method,path,token=None,data=None,mime=None,timeout=40):
    headers={}
    if token: headers['Authorization']='Bearer '+token
    if mime: headers['Content-Type']=mime
    conn=http.client.HTTPConnection('127.0.0.1',port,timeout=timeout)
    try:
        conn.request(method,path,body=data,headers=headers)
        res=conn.getresponse()
        raw=res.read(2049)
        require(len(raw)<=2048,'response too large')
        return res.status,json.loads(raw)
    finally:
        conn.close()

def main():
    require(os.geteuid()!=0,'regular user required')
    require(docker('image','inspect','neopep-validator:parser-security-r2','--format','{{.Id}}')==R2,'R2 mismatch')
    require(scanner_ready(),'scanner not ready')
    # Refuse any listener already present. No service or port is taken over.
    for port in (ORIGIN_PORT,DEV_PORT):
        with socket.socket() as s:
            s.bind(('127.0.0.1',port))
    sources={'image/jpeg':host_smoke.FIXTURES['image/jpeg'],**runpy.run_path(str(ROOT/'near-limit-r2.py'))['FIXTURES']}
    fixtures={}
    for mime,source in sources.items():
        r=host_smoke.run(['docker','--context','rootless',*host_smoke.SAFE[1:],
            '--entrypoint','/usr/bin/python3',R2,'-c',source],timeout=75)
        require(r.returncode==0 and r.stdout,'fixture creation failed: '+mime)
        require(len(r.stdout)<= (1048576 if mime=='image/jpeg' else 5242880),'fixture too large')
        require(mime=='image/jpeg' or len(r.stdout)>=4194304,'fixture too small')
        fixtures[mime]=r.stdout
    allowed={mime:hashlib.sha256(data).hexdigest() for mime,data in fixtures.items()}
    secret=secrets.token_hex(32)
    def validate(mime,data):
        # No external/user-provided file ever reaches a parser during this test.
        if hashlib.sha256(data).hexdigest()!=allowed.get(mime):
            return None
        info=docker('inspect','--format','{{.Id}} {{.Image}} {{.State.Running}}',SCANNER).split()
        if len(info)!=3 or info[1:]!=[SCANNER_IMAGE,'true']:
            return None
        return candidate_receipt(R2,info[0],mime,data,run=rootless_run)
    server=BoundedServer(('127.0.0.1',ORIGIN_PORT),make_operational_handler(secret,
        ready=scanner_ready,validate=validate,enabled=lambda:True))
    thread=threading.Thread(target=server.serve_forever,daemon=True)
    thread.start()
    proc=None
    log=tempfile.TemporaryFile(mode='w+b')
    last_ready='not_attempted'
    try:
        env=dict(os.environ,CI='true')
        env['PATH']=str(Path.home()/'.local/node/node-v24.23.0-linux-x64/bin')+':'+env.get('PATH','')
        command=['npx','--yes','wrangler@4.170.0','dev','--config',str(ROOT/'vpc-binary-probe/wrangler.jsonc'),
                 '--ip','127.0.0.1','--port',str(DEV_PORT),'--show-interactive-dev-session=false']
        proc=subprocess.Popen(command,cwd=ROOT,env=env,stdin=subprocess.DEVNULL,
                              stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
        print('VPC_BINARY_PROBE_START (synthetic only; isolated port)',flush=True)
        deadline=time.monotonic()+120
        while time.monotonic()<deadline:
            require(proc.poll() is None,'Wrangler exited; check local authentication and dependencies')
            try:
                status,body=request(DEV_PORT,'GET','/ready',timeout=5)
                last_ready='HTTP_'+str(status)
                if status==200 and body=={'ready':'neo-vpc-binary-probe-v2'}:
                    print('VPC_BINARY_WRANGLER_READY',flush=True)
                    break
            except (OSError,ValueError,http.client.HTTPException) as exc:
                last_ready=type(exc).__name__
            time.sleep(2)
        else:
            raise RuntimeError('Wrangler not ready')
        jpeg=fixtures['image/jpeg']
        status,body=request(DEV_PORT,'POST','/probe','0'*64,jpeg,'image/jpeg')
        require(status==200 and body=={'ok':False,'upstream':403},'invalid credential probe failed')
        status,body=request(DEV_PORT,'POST','/probe',secret,jpeg+b'x','image/jpeg')
        require(status==200 and body=={'ok':False,'upstream':200},'non-fixture probe failed')
        print('VPC_BINARY_NEGATIVE_OK',flush=True)
        for mime,data in fixtures.items():
            start=time.monotonic()
            status,body=request(DEV_PORT,'POST','/probe',secret,data,mime)
            if status!=200 or body!={'ok':True,'upstream':200}:
                print('VPC_BINARY_FAILED',mime,'http',status,'upstream',body.get('upstream') if isinstance(body,dict) and type(body.get('upstream')) is int else 'unknown',flush=True)
                raise RuntimeError('binary validation failed')
            print('VPC_BINARY_OK',mime,len(data),'bytes',round(time.monotonic()-start,3),'seconds',flush=True)
        print('PRIVATE_VPC_BINARY_OK (no storage, no real uploads)',flush=True)
    except Exception:
        print('VPC_BINARY_LAST_READINESS',last_ready,flush=True)
        raise
    finally:
        if proc is not None:
            try:
                os.killpg(proc.pid,signal.SIGTERM)
                proc.wait(timeout=10)
            except ProcessLookupError:
                pass
            except subprocess.TimeoutExpired:
                try: os.killpg(proc.pid,signal.SIGKILL)
                except ProcessLookupError: pass
                proc.wait(timeout=5)
        # Inspect only fixed classifications; never display raw Wrangler output.
        log.seek(0,os.SEEK_END)
        log.seek(max(0,log.tell()-131072))
        diagnostics=log.read().decode('utf-8',errors='replace')
        log.close()
        patterns={
            'binding_listed':r'PRIVATE_VALIDATOR',
            'remote_connecting':r'Establishing remote connection',
            'local_starting':r'Starting local server',
            'local_ready':r'Ready on http',
            'auth_error':r'not authenticated|authentication error|login required|invalid access token|unauthorized',
            'bundle_error':r'Could not resolve|Build failed|No matching export|Unexpected token',
            'port_conflict':r'EADDRINUSE|address already in use',
            'remote_proxy_error':r'remote proxy|remote binding.*error|remote connection.*failed',
            'network_error':r'ECONNREFUSED|ENOTFOUND|ETIMEDOUT|fetch failed|connection timeout',
            'runtime_error':r'\bERROR\b|Error:|exception',
        }
        print('VPC_BINARY_WRANGLER_DIAGNOSTICS',json.dumps({k:bool(re.search(v,diagnostics,re.I)) for k,v in patterns.items()}),flush=True)
        server.shutdown()
        server.server_close()
        thread.join(5)
        print('VPC_BINARY_LOCAL_LISTENER_CLOSED',flush=True)

if __name__=='__main__':
    main()
