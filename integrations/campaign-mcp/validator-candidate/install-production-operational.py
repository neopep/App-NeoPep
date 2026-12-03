"""Install Production operational adapter with both validation gates closed."""
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import time

BASE='4566b1931a6e089029a715ff37bc69c4b5af2f73'
INSTALLER='e2845dda8effddc9ed0f6feb2067c23284e1091e'
PREFIX='integrations/campaign-mcp/validator-candidate/'
ROOT=Path.home()/'.local/share/neopep-validator-production'
UNIT='neopep-validator-gateway-production.service'
UNIT_FILE=Path.home()/'.config/systemd/user'/UNIT
DROP=UNIT_FILE.parent/(UNIT+'.d')/'20-operational-candidate.conf'
TARGET=ROOT/'production_operational.py'
R2='sha256:973fc05933a3c88cdd34d26f939f4b42a9001e373f370a972f792895af22229f'
MODULES=('candidate_service.py','gateway.py','host_acceptance.py','host_smoke.py','persistent_gateway.py','persistent_runner.py','operational_gateway.py')

def require(ok,msg):
    if not ok: raise RuntimeError(msg)

def run(*args):
    return subprocess.check_output(args,stderr=subprocess.DEVNULL,timeout=45)

def ctl(*args):
    run('systemctl','--user',*args)

def safe_file(path):
    s=path.lstat()
    require(stat.S_ISREG(s.st_mode) and s.st_uid==os.getuid() and not s.st_mode&0o077,
            'unsafe file: '+path.name)
    return path.read_bytes()

def new_file(path,data):
    if path.exists() or path.is_symlink():
        require(safe_file(path)==data,'existing file differs: '+path.name)
        return False
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
    with os.fdopen(fd,'wb') as f: f.write(data)
    return True

def enabled():
    return (os.environ.get('NEO_PRODUCTION_VALIDATION_HOMOLOGATED')=='1'
            and os.environ.get('NEO_PRODUCTION_VALIDATION_ENABLED')=='1')

def validate(mime,data):
    from candidate_service import docker,SCANNER,SCANNER_IMAGE
    from persistent_gateway import bounded_run
    from persistent_runner import candidate_receipt
    if not enabled(): return None
    info=docker('inspect','--format','{{.Id}} {{.Image}} {{.State.Running}}',SCANNER).split()
    if (len(info)!=3 or info[1:]!=[SCANNER_IMAGE,'true']
            or not re.fullmatch('[a-f0-9]{64}',info[0])): return None
    def rootless(args,**kwargs):
        if not args or args[0]!='docker': raise ValueError('unexpected runtime')
        return bounded_run(['docker','--context','rootless',*args[1:]],**kwargs)
    return candidate_receipt(R2,info[0],mime,data,run=rootless)

def candidate_conversion_handler(handler):
    image = os.environ.get('NEO_PRODUCTION_CONVERSION_IMAGE_ID')
    if not image:
        return handler
    try:
        from conversion_gateway import make_sandbox_converter, with_conversion
        return with_conversion(
            handler, convert=make_sandbox_converter(image), validate=validate,
            conversion_enabled=lambda: os.environ.get('NEO_PRODUCTION_CONVERSION_HOMOLOGATED') == '1'
            and os.environ.get('NEO_PRODUCTION_CONVERSION_ENABLED') == '1')
    except (ImportError, ValueError):
        # Misconfigured optional conversion never prevents /validate startup.
        return handler

def serve():
    require(os.geteuid()!=0,'regular user required')
    from production_gateway import credential,ready
    from operational_gateway import BoundedServer,make_operational_handler
    handler=make_operational_handler(credential(),ready=ready,validate=validate,enabled=enabled)
    handler = candidate_conversion_handler(handler)
    with BoundedServer(('127.0.0.1',8790),handler) as server:
        server.serve_forever()

def check():
    subprocess.run(['python3','-B',str(ROOT/'production_gateway.py'),'check'],check=True,timeout=90)
    ctl('is-active','neopep-validator-gateway-candidate.service',UNIT)

def install():
    require(os.getuid()!=0,'regular Ubuntu user required')
    require(run('git','rev-parse','HEAD').decode().strip()==BASE,'unexpected checkout')
    require(ROOT.is_dir() and not ROOT.is_symlink() and ROOT.stat().st_uid==os.getuid()
            and ROOT.stat().st_mode&0o077==0,'unsafe Production directory')
    # Verify exact modules already accepted on the host; never replace them.
    for module in MODULES:
        require(safe_file(ROOT/module)==run('git','show',BASE+':'+PREFIX+module),'module mismatch: '+module)
    original=run('git','show',INSTALLER+':'+PREFIX+'install-production-gateway.py')
    require(safe_file(ROOT/'production_gateway.py')==original,'original gateway differs')
    require(str(ROOT/'production_gateway.py') in safe_file(UNIT_FILE).decode(),'unexpected service unit')
    require(not DROP.parent.is_symlink(),'unsafe drop-in path')
    existing=list(DROP.parent.glob('*.conf')) if DROP.parent.exists() else []
    require(all(x==DROP for x in existing),'unexpected existing service overrides')
    check()
    ctl('is-active','docker.service','neopep-validator-clamd-candidate.service','neopep-validator-tunnel-candidate.service')
    source=Path(__file__).read_bytes()
    compile(source,str(TARGET),'exec')
    require(not any(c in str(TARGET) for c in '\n\r"\\%$'),'unsupported path')
    config=('[Service]\nExecStart=\nExecStart=/usr/bin/python3 -B "'+str(TARGET)+'" serve\n'
            'Environment=NEO_PRODUCTION_VALIDATION_HOMOLOGATED=0\n'
            'Environment=NEO_PRODUCTION_VALIDATION_ENABLED=0\n').encode()
    new_file(TARGET,source)
    DROP.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
    created=new_file(DROP,config)
    try:
        ctl('daemon-reload')
        ctl('restart',UNIT)
        require(str(TARGET) in run('systemctl','--user','show',UNIT,'--property=ExecStart','--value').decode(),
                'operational entry point not loaded')
        check()
        print('PRODUCTION_OPERATIONAL_GATEWAY_READY_DISABLED (8790; Teste active; upload gate closed)',flush=True)
    except BaseException:
        if created:
            DROP.unlink()
            ctl('daemon-reload')
            ctl('restart',UNIT)
            check()
            print('PRODUCTION_HEALTH_GATEWAY_ROLLBACK_OK',flush=True)
        raise

if __name__=='__main__':
    try:
        require(len(sys.argv)==2 and sys.argv[1] in ('install','serve'),'usage: install|serve')
        {'install':install,'serve':serve}[sys.argv[1]]()
    except (Exception,KeyboardInterrupt) as exc:
        print('PRODUCTION_OPERATIONAL_FAILED:',str(exc) if isinstance(exc,RuntimeError) else type(exc).__name__,flush=True)
        raise SystemExit(1)
