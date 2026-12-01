"""Verify only the new R1 images. No release gate, no external listener."""
import datetime as dt
from pathlib import Path
import subprocess
import uuid

import gateway_smoke
import host_acceptance
from persistent_runner import checked_scan, fresh_version

SCANNER_IMAGE='neopep-validator:clamd-1.4.7-security-r1'
PARSER_IMAGE='neopep-validator:parser-security-r1'

def main():
    if subprocess.check_output(['docker','context','show'],text=True).strip()!='rootless':
        raise RuntimeError('rootless context required')
    config=Path.home()/'.config'/'neopep-validator'/'clamd.conf'
    if not config.is_file() or not Path('/var/lib/clamav').is_dir():
        raise RuntimeError('existing scanner config or signature database missing')
    name='neo-clamd-r1-check-'+uuid.uuid4().hex[:12]
    scanner_id=subprocess.check_output(['docker','image','inspect',SCANNER_IMAGE,'--format','{{.Id}}'],text=True).strip()
    parser_id=subprocess.check_output(['docker','image','inspect',PARSER_IMAGE,'--format','{{.Id}}'],text=True).strip()
    print('R1_IMAGES',scanner_id,parser_id,flush=True)
    try:
        subprocess.run(['docker','run','-d','--name',name,'--pull=never',
            '--network=none','--read-only','--cap-drop=ALL','--security-opt=no-new-privileges',
            '--user=65532:65532','--memory=2g','--memory-swap=2g','--cpus=1','--pids-limit=64',
            '--tmpfs','/tmp:rw,noexec,nosuid,nodev,size=64m',
            '--mount','type=bind,src=/var/lib/clamav,dst=/var/lib/clamav,readonly',
            '--mount','type=bind,src='+str(config)+',dst=/etc/neo-clamd.conf,readonly',
            scanner_id],check=True,timeout=30)
        host_acceptance.SCANNER=name
        print('R1_PING_VERSION_OK',host_acceptance.ready(),flush=True)
        now=dt.datetime.now(dt.timezone.utc)
        if not checked_scan(host_acceptance.scan(b'NeoPep clean synthetic fixture'),now):
            raise RuntimeError('clean scan failed')
        eicar=b'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'
        result=host_acceptance.scan(eicar)
        if not (result['result'].endswith(' FOUND') and 'eicar' in result['result'].lower()
                and result['before']==result['after']
                and fresh_version(result['before'],dt.datetime.now(dt.timezone.utc))):
            raise RuntimeError('EICAR detection failed')
        print('R1_CLEAN_EICAR_OK',flush=True)
        gateway_smoke.SCANNER=name
        gateway_smoke.PARSER=parser_id
        gateway_smoke.main()
    finally:
        result=subprocess.run(['docker','rm','-f',name],capture_output=True,timeout=30)
        if result.returncode:
            # A failed create may not leave a container. If present, refuse success.
            inspect=subprocess.run(['docker','inspect',name],capture_output=True,timeout=10)
            if inspect.returncode==0:
                raise RuntimeError('temporary R1 scanner cleanup failed')
    print('R1_REGRESSION_OK (temporary scanner removed; no upload authorization)',flush=True)

if __name__=='__main__':
    main()
