"""Local R1 service staging. Health only; media validation is deliberately disabled.

Installs two separate user systemd units, never changes existing scanner tests,
does not create a tunnel, does not set any upload gate or print credentials.
"""
import datetime as dt
import hmac
import http.client
import http.server
import json
import os
from pathlib import Path
import re
import secrets
import stat
import subprocess
import sys
import time

from gateway import make_handler
from host_acceptance import COMMAND
from persistent_gateway import bounded_run
from persistent_runner import fresh_version

SCANNER='neopep-clamd-r1-service'
SCANNER_IMAGE='sha256:9b8373675bb760b3ee4407ef3877062c46208d96c8d872a6b5055ea3a0132f0a'
PARSER_IMAGE='sha256:4bc6069fb6fd7e38c10d5b32dcf89012dc64efb0d44aa718d8993520a44c2351'
ROOT=Path.home()/'.config'/'neopep-validator'
SECRET=ROOT/'candidate-health.secret'
CLAMD_UNIT='neopep-validator-clamd-candidate.service'
HTTP_UNIT='neopep-validator-gateway-candidate.service'
PORT=8788

def docker(*args):
    return subprocess.check_output(['docker','--context','rootless',*args],text=True,timeout=12).strip()

def credential(create=False):
    if create and not SECRET.exists():
        fd=os.open(SECRET,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
        with os.fdopen(fd,'w') as f:
            f.write(secrets.token_hex(32)+'\n')
    fd=os.open(SECRET,os.O_RDONLY|os.O_NOFOLLOW)
    with os.fdopen(fd) as f:
        s=os.fstat(f.fileno())
        if not stat.S_ISREG(s.st_mode) or s.st_uid!=os.getuid() or s.st_mode&0o077:
            raise RuntimeError('unsafe credential file permissions')
        value=f.read(128).strip()
    if not re.fullmatch('[0-9a-f]{64}',value):
        raise RuntimeError('invalid local health credential')
    return value

def scanner_ready():
    try:
        info=docker('inspect','--format','{{.Id}} {{.Image}} {{.State.Running}}',SCANNER).split()
        if len(info)!=3 or info[1:]!=[SCANNER_IMAGE,'true'] or not re.fullmatch('[0-9a-f]{64}',info[0]):
            return False
        if docker('image','inspect',PARSER_IMAGE,'--format','{{.Id}}')!=PARSER_IMAGE:
            return False
        def request(cmd):
            r=bounded_run(['docker','--context','rootless','exec','--user','65532:65532',
                           info[0],'/usr/bin/python3','-c',COMMAND,cmd],timeout=8)
            return r.stdout.decode('ascii').strip() if r.returncode==0 else ''
        v=request('VERSION')
        return (v.startswith('ClamAV 1.4.7/') and
                fresh_version(v,dt.datetime.now(dt.timezone.utc)) and request('PING')=='PONG')
    except (OSError,ValueError,subprocess.SubprocessError):
        return False

def serve():
    secret=credential()
    base=make_handler(secret,PARSER_IMAGE,'unused',runner=lambda *a:None)
    class HealthOnly(base):
        def authorized(self):
            values=self.headers.get_all('Authorization') or []
            return len(values)==1 and hmac.compare_digest(values[0],'Bearer '+secret)
        def do_GET(self):
            if not self.authorized() or self.path!='/health':
                return self.reject(403)
            ready=scanner_ready()
            return self.reply(200 if ready else 503,{'ready':ready,'validationEnabled':False,'mode':'candidate'})
        def do_POST(self):
            return self.reject(503 if self.authorized() else 403)
    with http.server.HTTPServer(('127.0.0.1',PORT),HealthOnly) as server:
        server.serve_forever()

def ctl(*args):
    subprocess.run(['systemctl','--user',*args],check=True,timeout=90)

def install():
    if os.geteuid()==0 or subprocess.check_output(['docker','context','show'],text=True).strip()!='rootless':
        raise RuntimeError('run as regular Ubuntu user in rootless context')
    for image in (SCANNER_IMAGE,PARSER_IMAGE):
        if docker('image','inspect',image,'--format','{{.Id}}')!=image:
            raise RuntimeError('tested R1 image ID mismatch')
    if not (ROOT/'clamd.conf').is_file() or not Path('/var/lib/clamav').is_dir():
        raise RuntimeError('scanner configuration/database missing')
    credential(create=True)
    units=Path.home()/'.config'/'systemd'/'user'
    units.mkdir(parents=True,exist_ok=True)
    # Use reviewed local paths and explicitly pinned image IDs. Systemd owns
    # only this new container; existing candidate containers remain untouched.
    config=str(ROOT/'clamd.conf')
    script=str(Path(__file__).resolve())
    if any(c in config+script for c in ('\n','\r','"','\\','%','$')):
        raise RuntimeError('unsupported character in service path')
    scanner_unit=f'''[Unit]
Description=NeoPep candidate ClamD R1
Requires=docker.service
After=docker.service
[Service]
Type=simple
ExecStart=/usr/bin/docker --context rootless run --rm --name {SCANNER} --pull=never --network=none --read-only --cap-drop=ALL --security-opt=no-new-privileges --user=65532:65532 --memory=2g --memory-swap=2g --cpus=1 --pids-limit=64 --tmpfs /tmp:rw,noexec,nosuid,nodev,size=64m --mount type=bind,src=/var/lib/clamav,dst=/var/lib/clamav,readonly "--mount=type=bind,src={config},dst=/etc/neo-clamd.conf,readonly" --log-driver=local --log-opt max-size=5m --log-opt max-file=2 {SCANNER_IMAGE}
ExecStop=/usr/bin/docker --context rootless stop -t 15 {SCANNER}
Restart=always
RestartSec=5
TimeoutStopSec=30
[Install]
WantedBy=default.target
'''
    http_unit=f'''[Unit]
Description=NeoPep candidate local gateway (health only)
Wants={CLAMD_UNIT}
After={CLAMD_UNIT}
[Service]
Type=simple
ExecStart=/usr/bin/python3 "{script}" serve
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
UMask=0077
[Install]
WantedBy=default.target
'''
    files={units/CLAMD_UNIT:scanner_unit,units/HTTP_UNIT:http_unit}
    for path,value in files.items():
        if path.exists() and path.read_text()!=value:
            raise RuntimeError('refusing to overwrite existing unit: '+path.name)
    # Do not adopt or stop a pre-existing unmanaged container.
    if not (units/CLAMD_UNIT).exists():
        existing=subprocess.run(['docker','--context','rootless','inspect',SCANNER],capture_output=True,timeout=12)
        if existing.returncode==0:
            raise RuntimeError('candidate service container name already occupied')
    for path,value in files.items():
        if not path.exists():
            with path.open('x') as f:
                f.write(value)
    ctl('daemon-reload')
    ctl('enable','--now',CLAMD_UNIT,HTTP_UNIT)
    check()

def check():
    secret=credential()
    def request(method,path,token):
        conn=http.client.HTTPConnection('127.0.0.1',PORT,timeout=25)
        try:
            conn.request(method,path,headers={'Authorization':'Bearer '+token})
            r=conn.getresponse()
            return r.status,json.loads(r.read(2049))
        finally:
            conn.close()
    deadline=time.monotonic()+120
    while time.monotonic()<deadline:
        try:
            status,body=request('GET','/health',secret)
            if status==200 and body=={'ready':True,'validationEnabled':False,'mode':'candidate'}:
                if request('GET','/health','invalid')[0]!=403:
                    raise RuntimeError('health authentication failed')
                if request('POST','/validate',secret)[0]!=503:
                    raise RuntimeError('candidate upload gate failed')
                ctl('is-active',CLAMD_UNIT,HTTP_UNIT)
                print('LOCAL_CANDIDATE_SERVICE_OK (health only; uploads disabled)',flush=True)
                return
        except (OSError,http.client.HTTPException):
            pass
        time.sleep(2)
    raise RuntimeError('candidate service not ready; inspect user systemd status')

if __name__=='__main__':
    actions={'install':install,'serve':serve,'check':check}
    if len(sys.argv)!=2 or sys.argv[1] not in actions:
        raise SystemExit('usage: candidate_service.py install|serve|check')
    actions[sys.argv[1]]()
