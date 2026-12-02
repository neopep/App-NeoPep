"""Production VPC synthetic-only binary probe; restore health gateway on exit."""
import errno
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import traceback

BASE='4566b1931a6e089029a715ff37bc69c4b5af2f73'
MEDIA='7ed187bb761468a25dce55998176cec78c334205'
PREFIX='integrations/campaign-mcp/'
ROOT=Path.cwd()/PREFIX/'validator-candidate'
INSTALLED=Path.home()/'.local/share/neopep-validator-production'
UNIT='neopep-validator-gateway-production.service'
SERVICE='01a234bf-a113-7b52-8c38-60c223083839'

def run(*args):
    return subprocess.check_output(args,stderr=subprocess.DEVNULL,timeout=45)

def require(ok,msg):
    if not ok: raise RuntimeError(msg)

def gitfile(ref,path):
    return run('git','show',ref+':'+PREFIX+path)

def health():
    subprocess.run(['python3','-B',str(INSTALLED/'production_gateway.py'),'check'],check=True,timeout=90)

def restore():
    run('systemctl','--user','start',UNIT)
    health()
    print('PRODUCTION_HEALTH_GATEWAY_RESTORED',flush=True)

def interrupt(*_):
    raise KeyboardInterrupt()

def main():
    require(os.getuid()!=0,'regular user required')
    require(run('git','rev-parse','HEAD').decode().strip()==BASE,'unexpected local checkout')
    run('git','diff','--quiet','HEAD','--',str(ROOT.relative_to(Path.cwd())))
    health()
    sys.path.insert(0,str(ROOT))
    # Execute the previously homologated fixture harness, not a new parser.
    ns={'__name__':'production_fixture_harness','__file__':str(ROOT/'vpc-binary-smoke.py')}
    source=gitfile(BASE,'validator-candidate/vpc-binary-smoke.py')
    # A stopped HTTPServer can leave TCP sockets in TIME_WAIT.
    old=b"        with socket.socket() as s:\n            s.bind(('127.0.0.1',port))"
    new=b"        with socket.socket() as s:\n            s.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)\n            try: s.bind(('127.0.0.1',port))\n            except OSError as exc: raise RuntimeError(f'port {port} bind errno {exc.errno}') from None\n        print('PRODUCTION_BINARY_PORT_READY',port,flush=True)"
    require(source.count(old)==1,'unexpected harness port preflight')
    source=source.replace(old,new)
    exec(compile(source,ns['__file__'],'exec'),ns)
    ns['ORIGIN_PORT']=8790
    # The harness uses a random ephemeral credential and exact fixture hashes.
    with tempfile.TemporaryDirectory(prefix='neo-prod-binary-') as directory:
        dest=Path(directory)
        for name in ('media-validator.mjs','media-transfer.mjs','media-broker.mjs','media-plan.mjs','environments.mjs'):
            path=dest/'src'/name
            path.parent.mkdir(parents=True,exist_ok=True)
            path.write_bytes(gitfile(MEDIA,'src/'+name))
        worker=gitfile(BASE,'validator-candidate/vpc-binary-probe/worker.mjs').decode()
        old="const destination=new URL(r.url);destination.port='8791';const res=await env.PRIVATE_VALIDATOR.fetch(new Request(destination,r));"
        require(worker.count(old)==1,'unexpected probe source')
        worker=worker.replace(old,"const res=await env.PRODUCTION_PRIVATE_VALIDATOR.fetch(r);")
        require(worker.count("},token);")==1 and worker.count("environment:'test'")==1,'unexpected probe contract')
        worker=worker.replace("},token);","},token,'production',true);").replace("environment:'test'","environment:'production'")
        # Assert the production adapter selected the actual production address.
        worker=worker.replace("const res=await env.PRODUCTION_PRIVATE_VALIDATOR.fetch(r);","if(new URL(r.url).origin!=='http://127.0.0.1:8790')throw Error('WRONG_ORIGIN');const res=await env.PRODUCTION_PRIVATE_VALIDATOR.fetch(r);")
        path=dest/'validator-candidate/vpc-binary-probe'
        path.mkdir(parents=True)
        (path/'worker.mjs').write_text(worker)
        config={'name':'neopep-production-binary-probe-local','main':'worker.mjs',
                'compatibility_date':'2026-11-26','workers_dev':False,'preview_urls':False,
                'vpc_services':[{'binding':'PRODUCTION_PRIVATE_VALIDATOR','service_id':SERVICE,'remote':True}]}
        (path/'wrangler.jsonc').write_text(json.dumps(config))
        check="import {pathToFileURL} from 'node:url';const {default:w}=await import(pathToFileURL(process.argv[1]).href);const r=await w.fetch(new Request('http://localhost/ready'),{});if(r.status!==200||(await r.json()).ready!=='neo-vpc-binary-probe-v2')throw Error('probe contract');"
        subprocess.run(['node','--input-type=module','-e',check,str(path/'worker.mjs')],env=ns['runtime_env'](),check=True,timeout=30,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        print('PRODUCTION_BINARY_MODULES_OK',flush=True)
        signal.signal(signal.SIGTERM,interrupt)
        # Only the unused Production health-only listener is temporarily stopped.
        # The existing Teste unit and scanner remain active throughout.
        try:
            run('systemctl','--user','stop',UNIT)
            ns['main'](path/'wrangler.jsonc')
        finally:
            restore()
    print('PRODUCTION_PRIVATE_VPC_BINARY_OK (synthetic only; gateway restored; no deploy)',flush=True)

if __name__=='__main__':
    try:
        main()
    except (Exception,KeyboardInterrupt) as exc:
        if isinstance(exc,OSError):
            frame=traceback.extract_tb(exc.__traceback__)[-1]
            print('PRODUCTION_BINARY_OS_ERROR',exc.errno,errno.errorcode.get(exc.errno,'UNKNOWN'),Path(frame.filename).name,frame.lineno,flush=True)
        print('PRODUCTION_BINARY_FAILED:',str(exc) if isinstance(exc,RuntimeError) else type(exc).__name__,flush=True)
        raise SystemExit(1)
