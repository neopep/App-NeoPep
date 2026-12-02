"""Private Production VPC health acceptance. No deploy, upload or gate changes."""
import http.client
import json
import os
from pathlib import Path
import re
import signal
import socket
import stat
import subprocess
import tempfile
import time

BASE='4566b1931a6e089029a715ff37bc69c4b5af2f73'
PREFIX='integrations/campaign-mcp/validator-candidate/vpc-probe/'
SERVICE='01a234bf-a113-7b52-8c38-60c223083839'
PORT=8792
ROOT=Path.home()/'.local/share/neopep-validator-production'

def require(ok,message):
    if not ok: raise RuntimeError(message)

def get(path):
    return subprocess.check_output(['git','show',BASE+':'+PREFIX+path],timeout=30).decode()

def credential():
    with os.fdopen(os.open(ROOT/'production.secret',os.O_RDONLY|os.O_NOFOLLOW)) as f:
        s=os.fstat(f.fileno())
        require(stat.S_ISREG(s.st_mode) and s.st_uid==os.getuid() and s.st_mode&0o077==0,'unsafe credential')
        value=f.read(128).strip()
    require(re.fullmatch('[a-f0-9]{64}',value) is not None,'invalid credential')
    return value

def probe(token):
    conn=http.client.HTTPConnection('127.0.0.1',PORT,timeout=45)
    try:
        conn.request('GET','/probe',headers={'Authorization':'Bearer '+token})
        res=conn.getresponse()
        raw=res.read(2049)
        require(len(raw)<=2048,'response too large')
        return res.status,json.loads(raw)
    finally:
        conn.close()

def main():
    require(os.getuid()!=0,'regular user required')
    subprocess.run(['python3','-B',str(ROOT/'production_gateway.py'),'check'],check=True,timeout=90)
    secret=credential()
    with socket.socket() as s: s.bind(('127.0.0.1',PORT))
    with tempfile.TemporaryDirectory(prefix='neo-production-vpc-health-') as directory, tempfile.TemporaryFile() as log:
        dest=Path(directory)
        worker=get('worker.mjs')
        require(worker.count('http://127.0.0.1:8788')==1,'unexpected worker contract')
        (dest/'worker.mjs').write_text(worker.replace('http://127.0.0.1:8788','http://127.0.0.1:8790'))
        config={'name':'neopep-production-vpc-health-local','main':'worker.mjs',
                'compatibility_date':'2026-11-26','workers_dev':False,'preview_urls':False,
                'vpc_services':[{'binding':'PRIVATE_VALIDATOR','service_id':SERVICE,'remote':True}]}
        (dest/'wrangler.json').write_text(json.dumps(config))
        env=dict(os.environ,CI='true')
        env['PATH']=str(Path.home()/'.local/node/node-v24.23.0-linux-x64/bin')+':'+env.get('PATH','')
        proc=subprocess.Popen(['npx','--yes','wrangler@4.170.0','dev','--config',str(dest/'wrangler.json'),
                '--ip','127.0.0.1','--port',str(PORT),'--show-interactive-dev-session=false'],
                cwd=dest,env=env,stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
        try:
            print('PRODUCTION_VPC_HEALTH_START (no deploy; validation disabled)',flush=True)
            deadline=time.monotonic()+120
            while time.monotonic()<deadline:
                require(proc.poll() is None,'Wrangler exited')
                try:
                    status,body=probe(secret)
                except (OSError,ValueError,http.client.HTTPException):
                    time.sleep(2)
                    continue
                expected={'ok':True,'denied':403,'health':200,'uploads':503,'ready':True,'validationEnabled':False}
                if status==200 and body==expected:
                    print('PRODUCTION_PRIVATE_VPC_HEALTH_OK (health=200; denied=403; uploads=503)',flush=True)
                    return
                print('PRODUCTION_VPC_STATUS',status, {k:body.get(k) for k in ('denied','health','uploads') if type(body.get(k)) is int} if isinstance(body,dict) else {},flush=True)
                raise RuntimeError('private health contract failed')
            raise RuntimeError('Wrangler readiness timeout')
        finally:
            try:
                os.killpg(proc.pid,signal.SIGTERM)
                proc.wait(timeout=10)
            except ProcessLookupError:
                pass
            except subprocess.TimeoutExpired:
                os.killpg(proc.pid,signal.SIGKILL)
                proc.wait(timeout=5)
            log.seek(0,os.SEEK_END)
            log.seek(max(0,log.tell()-131072))
            diagnostics=log.read().decode('utf-8',errors='replace')
            print('PRODUCTION_VPC_DIAGNOSTICS',json.dumps({k:bool(re.search(v,diagnostics,re.I)) for k,v in {
                'binding_listed':'PRIVATE_VALIDATOR','remote_connecting':'Establishing remote connection',
                'local_ready':'Ready on http','auth_error':'not authenticated|authentication error|login required|unauthorized',
                'runtime_error':r'\\bERROR\\b|Error:|exception',
                'network_error':'ECONNREFUSED|ENOTFOUND|ETIMEDOUT|fetch failed'}.items()}),flush=True)
            print('PRODUCTION_VPC_PROBE_CLOSED',flush=True)

if __name__=='__main__':
    try:
        main()
    except Exception as exc:
        print('PRODUCTION_VPC_HEALTH_FAILED:',str(exc) if isinstance(exc,RuntimeError) else type(exc).__name__,flush=True)
        raise SystemExit(1)
