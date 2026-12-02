"""Install a separate loopback-only Production health gateway. No upload gate."""
import http.client
import json
import os
from pathlib import Path
import re
import secrets
import socket
import stat
import subprocess
import sys
import time

BASE='4566b1931a6e089029a715ff37bc69c4b5af2f73'
PREFIX='integrations/campaign-mcp/validator-candidate/'
R2='sha256:973fc05933a3c88cdd34d26f939f4b42a9001e373f370a972f792895af22229f'
ROOT=Path.home()/'.local/share/neopep-validator-production'
SECRET=ROOT/'production.secret'
UNIT='neopep-validator-gateway-production.service'
UNIT_PATH=Path.home()/'.config/systemd/user'/UNIT
PORT=8790
MODULES=('candidate_service.py','gateway.py','host_acceptance.py','host_smoke.py','persistent_gateway.py','persistent_runner.py','operational_gateway.py')

def require(ok, msg):
    if not ok: raise RuntimeError(msg)

def run(*args):
    return subprocess.check_output(args,stderr=subprocess.DEVNULL,timeout=30)

def write_new(path,data,mode=0o600):
    if path.exists() or path.is_symlink():
        require(not path.is_symlink() and path.is_file() and path.read_bytes()==data,
                'existing file differs: '+path.name)
        return
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,mode)
    with os.fdopen(fd,'wb') as f: f.write(data)

def credential(create=False):
    if create and not SECRET.exists():
        fd=os.open(SECRET,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
        with os.fdopen(fd,'w') as f: f.write(secrets.token_hex(32)+'\n')
    with os.fdopen(os.open(SECRET,os.O_RDONLY|os.O_NOFOLLOW)) as f:
        s=os.fstat(f.fileno())
        require(stat.S_ISREG(s.st_mode) and s.st_uid==os.getuid() and s.st_mode&0o077==0,'unsafe credential')
        value=f.read(128).strip()
    require(re.fullmatch('[a-f0-9]{64}',value) is not None,'invalid credential')
    return value

def ready():
    from candidate_service import docker, scanner_ready
    try:
        return scanner_ready() and docker('image','inspect',R2,'--format','{{.Id}}')==R2
    except Exception:
        return False

def serve():
    require(os.geteuid()!=0,'regular user required')
    from operational_gateway import BoundedServer,make_operational_handler
    handler=make_operational_handler(credential(),ready=ready,validate=lambda *_:None,enabled=lambda:False)
    with BoundedServer(('127.0.0.1',PORT),handler) as server:
        server.serve_forever()

def request(method,path,token):
    c=http.client.HTTPConnection('127.0.0.1',PORT,timeout=20)
    try:
        c.request(method,path,headers={'Authorization':'Bearer '+token})
        r=c.getresponse()
        return r.status,json.loads(r.read(2049))
    finally:
        c.close()

def check():
    secret=credential()
    for _ in range(12):
        try:
            status,body=request('GET','/health',secret)
            if status==200 and body=={'ready':True,'validationEnabled':False,'mode':'candidate'}:
                require(request('GET','/health','0'*64)[0]==403,'credential rejection failed')
                require(request('POST','/validate',secret)[0]==503,'validation gate failed')
                run('systemctl','--user','is-active',UNIT,'neopep-validator-gateway-candidate.service')
                print('PRODUCTION_GATEWAY_HEALTH_OK (8790; validation disabled; Teste active)',flush=True)
                return
        except (OSError,http.client.HTTPException): pass
        time.sleep(2)
    raise RuntimeError('production gateway health not ready')

def install():
    require(os.geteuid()!=0,'regular Ubuntu user required')
    require(run('git','rev-parse','HEAD').decode().strip()==BASE,'local commit changed; review before install')
    run('systemctl','--user','is-active','docker.service','neopep-validator-clamd-candidate.service',
        'neopep-validator-gateway-candidate.service','neopep-validator-tunnel-candidate.service')
    require(run('docker','--context','rootless','image','inspect',R2,'--format','{{.Id}}').decode().strip()==R2,
            'R2 parser mismatch')
    ROOT.mkdir(parents=True,exist_ok=True,mode=0o700)
    require(not ROOT.is_symlink() and ROOT.stat().st_uid==os.getuid() and ROOT.stat().st_mode&0o077==0,'unsafe directory')
    script=ROOT/'production_gateway.py'
    for module in MODULES:
        write_new(ROOT/module,run('git','show',BASE+':'+PREFIX+module))
    write_new(script,Path(__file__).read_bytes())
    credential(create=True)
    sys.path.insert(0,str(ROOT))
    require(ready(),'scanner or parser not ready')
    require(not any(c in str(script) for c in '\n\r"\\%$'),'unsupported path')
    unit=f"""[Unit]
Description=NeoPep private Production gateway (health only)
After=neopep-validator-clamd-candidate.service
[Service]
Type=simple
ExecStart=/usr/bin/python3 -B "{script}" serve
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
UMask=0077
[Install]
WantedBy=default.target
"""
    if not UNIT_PATH.exists():
        with socket.socket() as s: s.bind(('127.0.0.1',PORT))
    UNIT_PATH.parent.mkdir(parents=True,exist_ok=True)
    write_new(UNIT_PATH,unit.encode())
    run('systemctl','--user','daemon-reload')
    run('systemctl','--user','enable','--now',UNIT)
    check()

if __name__=='__main__':
    try:
        require(len(sys.argv)==2 and sys.argv[1] in ('install','check','serve'),'usage: install|check|serve')
        {'install':install,'check':check,'serve':serve}[sys.argv[1]]()
    except Exception as e:
        print('PRODUCTION_GATEWAY_FAILED: '+(str(e) if isinstance(e,RuntimeError) else type(e).__name__),file=sys.stderr)
        sys.exit(1)
