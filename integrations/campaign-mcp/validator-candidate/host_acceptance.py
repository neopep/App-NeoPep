"""Local candidate-only scanner acceptance checks. Never enables uploads."""
import datetime as dt
import json
import os
from pathlib import Path
import subprocess
import time

import host_smoke
from persistent_runner import CLIENT, candidate_receipt, checked_scan, fresh_version

SCANNER = 'neopep-clamd-147-test'
PARSER = 'neopep-validator:parser-audit'
COMMAND = r"""
import socket, sys
with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as s:
    s.settimeout(7)
    s.connect('/tmp/clamd.sock')
    s.sendall(b'z'+sys.argv[1].encode('ascii')+b'\0')
    response=bytearray()
    while len(response)<512:
        b=s.recv(1)
        if b==b'\0':
            print(response.decode('ascii'))
            break
        if not b: raise RuntimeError('incomplete response')
        response.extend(b)
    else: raise RuntimeError('oversized response')
"""

def run(*args, data=None, timeout=20, check=True):
    return subprocess.run(args, input=data, capture_output=True, timeout=timeout, check=check)

def out(*args, **kw):
    return run(*args, **kw).stdout.decode('utf-8').strip()

def request(cmd):
    return out('docker','exec','--user','65532:65532',SCANNER,
               '/usr/bin/python3','-c',COMMAND,cmd,timeout=10)

def ready():
    end=time.monotonic()+90
    while time.monotonic()<end:
        try:
            v=request('VERSION')
            if request('PING')=='PONG' and v.startswith('ClamAV 1.4.7/') and fresh_version(v,dt.datetime.now(dt.timezone.utc)):
                return v
        except (subprocess.SubprocessError, OSError):
            pass
        time.sleep(2)
    raise RuntimeError('ClamD did not become ready with fresh signatures')

def scan(data):
    return json.loads(out('docker','exec','-i','--user','65532:65532',SCANNER,
                          '/usr/bin/python3','-c',CLIENT,data=data,timeout=12))

def memory():
    return out('docker','stats','--no-stream','--format','{{.Name}} {{.MemUsage}} {{.CPUPerc}}',SCANNER)

def peak():
    return out('docker','exec',SCANNER,'/bin/cat','/sys/fs/cgroup/memory.peak',check=False)

def main():
    if out('docker','context','show')!='rootless':
        raise RuntimeError('rootless context required')
    image=out('docker','image','inspect',PARSER,'--format','{{.Id}}')
    state=json.loads(out('docker','inspect',SCANNER))[0]
    h=state['HostConfig']
    expected_image=out('docker','image','inspect','neopep-validator:clamd-1.4.7-audit','--format','{{.Id}}')
    binds=[m for m in state['Mounts'] if m['Type']=='bind']
    other=[m for m in state['Mounts'] if m['Type']!='bind']
    if not (state['State']['Running'] and state['Image']==expected_image
            and state['Config']['User']=='65532:65532' and h['NetworkMode']=='none'
            and h['ReadonlyRootfs'] and not h['Privileged'] and 'ALL' in h['CapDrop']
            and any(s.startswith('no-new-privileges') for s in h['SecurityOpt'])
            and h['Memory']==h['MemorySwap']==2147483648
            and h['NanoCpus']==1000000000 and h['PidsLimit']==64
            and not h.get('PortBindings') and set(h.get('Tmpfs') or {})=={'/tmp'}
            and {'noexec','nosuid','nodev','size=64m'}.issubset(set(h['Tmpfs']['/tmp'].split(',')))
            and {m['Destination'] for m in binds}=={'/var/lib/clamav','/etc/neo-clamd.conf'}
            and all(not m['RW'] for m in binds)
            and all(m['Type']=='tmpfs' and m['Destination']=='/tmp' for m in other)):
        raise RuntimeError('candidate isolation configuration mismatch')
    print('ISOLATION_CONFIG_OK',flush=True)
    scanner_id=state['Id']
    print('PING_VERSION_OK',ready(),flush=True)
    clean=scan(b'NeoPep synthetic clean fixture')
    if not checked_scan(clean,dt.datetime.now(dt.timezone.utc)):
        raise RuntimeError('clean scan failed')
    # Standard harmless EICAR antivirus test string, streamed without writing a file.
    eicar=b'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'
    infected=scan(eicar)
    if not (infected['result'].endswith(' FOUND') and 'eicar' in infected['result'].lower()
            and infected['before']==infected['after'] and fresh_version(infected['before'],dt.datetime.now(dt.timezone.utc))):
        raise RuntimeError('EICAR not detected: '+repr(infected))
    print('CLEAN_EICAR_OK',infected['result'],flush=True)
    print('MEMORY_BEFORE',memory(),'CGROUP_PEAK_BYTES',peak() or 'unavailable',flush=True)
    since=dt.datetime.now(dt.timezone.utc).isoformat()
    response=request('RELOAD')
    if response!='RELOADING':
        raise RuntimeError('reload refused: '+response)
    end=time.monotonic()+120
    while time.monotonic()<end:
        logs=run('docker','logs','--since',since,SCANNER)
        log=(logs.stdout+logs.stderr).decode(errors='replace').lower()
        if 'database reload completed' in log or 'database correctly reloaded' in log:
            break
        time.sleep(2)
    else:
        raise RuntimeError('reload completion not observed')
    print('RELOAD_OK',ready(),flush=True)
    print('MEMORY_AFTER',memory(),'CGROUP_LIFETIME_PEAK_BYTES',peak() or 'unavailable',flush=True)
    fixture=host_smoke.run(host_smoke.SAFE+['--entrypoint','/usr/bin/python3',image,'-c',host_smoke.FIXTURES['image/jpeg']],timeout=30)
    if fixture.returncode or not fixture.stdout:
        raise RuntimeError('could not generate synthetic fixture')
    data=fixture.stdout
    # Stop only the new candidate. Always attempt to restore it.
    try:
        run('docker','stop',SCANNER,timeout=30)
        if candidate_receipt(image,scanner_id,'image/jpeg',data) is not None:
            raise RuntimeError('runner accepted media while scanner was stopped')
        print('UNAVAILABLE_FAIL_CLOSED_OK',flush=True)
    finally:
        run('docker','start',SCANNER,timeout=30)
        print('RECOVERY_READY',ready(),flush=True)
    receipt=candidate_receipt(image,scanner_id,'image/jpeg',data)
    if not receipt or receipt.get('valid') is not True:
        raise RuntimeError('runner did not recover')
    print('RECOVERY_RUNNER_OK',flush=True)
    # Simulated stale signature and subprocess timeout cases, not a physical stale database.
    result=run('python3','-m','unittest','test_persistent_runner',timeout=30)
    print('STALE_TIMEOUT_CONTRACT_OK',result.stderr.decode().strip(),flush=True)
    # Local inventory, not an audit verdict. No credentials or media are collected.
    root=Path.home()/'.config'/'neopep-validator'
    root.mkdir(mode=0o700,exist_ok=True)
    path=root/('dependency-inventory-'+dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')+'.txt')
    with os.fdopen(os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),'w') as f:
        for label,ref in [('scanner',expected_image),('parser',image)]:
            f.write('\n'+label+' '+ref+'\n')
            args=['docker','run','--rm','--pull=never','--network=none','--read-only','--cap-drop=ALL',
                  '--security-opt=no-new-privileges','--user=65532:65532','--memory=256m',
                  '--memory-swap=256m','--cpus=1','--pids-limit=64','--log-driver=none',
                  '--entrypoint','/usr/bin/dpkg-query',ref,'-W','-f=${Package}\t${Version}\n']
            f.write(out(*args,timeout=30)+'\n')
        f.write('\nFFmpeg\n'+out(*(host_smoke.SAFE+['--entrypoint','/usr/bin/ffmpeg',image,'-version']),timeout=20)+'\n')
        f.write('\nPython media packages\n'+out(*(host_smoke.SAFE+['--entrypoint','/usr/bin/python3',image,'-c','import PIL,pypdf; from PIL import features; print(PIL.__version__,pypdf.__version__); features.pilinfo()']),timeout=20)+'\n')
    print('INVENTORY_SAVED',path,flush=True)
    print('CLAMD_ACCEPTANCE_CHECKS_OK (dependency audit and gateway still pending)',flush=True)

if __name__=='__main__':
    main()
