"""Local diagnostics for the existing private Teste validator."""
import argparse
import datetime as dt
import fcntl
import http.client
import json
import os
from pathlib import Path
import shutil
import subprocess
import time

from candidate_service import CLAMD_UNIT, HTTP_UNIT, PARSER_IMAGE, PORT, SCANNER, SCANNER_IMAGE, credential
from host_acceptance import COMMAND
from persistent_gateway import bounded_run
from persistent_runner import fresh_version

TUNNEL = 'neopep-validator-tunnel-candidate.service'
UNITS = ('docker.service', CLAMD_UNIT, HTTP_UNIT, TUNNEL)


def run(*args):
    try:
        p = subprocess.run(args, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=12)
        return p.stdout.strip() if p.returncode == 0 else ''
    except (OSError, subprocess.SubprocessError):
        return ''


def docker(*args):
    return run('docker', '--context', 'rootless', *args)


def health():
    conn = http.client.HTTPConnection('127.0.0.1', PORT, timeout=12)
    try:
        conn.request('GET', '/health', headers={'Authorization': 'Bearer ' + credential()})
        result = conn.getresponse()
        data = json.loads(result.read(2049))
        return result.status == 200 and data.get('ready') is True
    except (OSError, ValueError, RuntimeError, AttributeError, http.client.HTTPException):
        return False
    finally:
        conn.close()


def scanner_isolated(raw):
    try:
        image, running, user, host, mounts = raw.split('|',4)
        host, mounts = json.loads(host), json.loads(mounts)
        binds = [mount for mount in mounts if mount['Type']=='bind']
        options = set((host.get('Tmpfs') or {}).get('/tmp','').split(','))
        return (image==SCANNER_IMAGE and running=='true' and user=='65532:65532'
                and host['NetworkMode']=='none' and host['ReadonlyRootfs'] and not host['Privileged']
                and 'ALL' in host['CapDrop'] and any(flag in ('no-new-privileges','no-new-privileges:true')
                                                    for flag in host['SecurityOpt'])
                and host['Memory']==host['MemorySwap']==2147483648
                and host['PidsLimit']==64 and host['NanoCpus']==1000000000
                and not host.get('PortBindings') and not host.get('Devices')
                and set(host.get('Tmpfs') or {})=={'/tmp'}
                and {'noexec','nosuid','nodev','size=64m'}<=options
                and {mount['Destination'] for mount in binds}=={'/var/lib/clamav','/etc/neo-clamd.conf'}
                and all(not mount['RW'] for mount in binds)
                and all(mount['Type']=='bind' or (mount['Type']=='tmpfs' and mount['Destination']=='/tmp') for mount in mounts))
    except (ValueError, TypeError, KeyError, AttributeError):
        return False


def report():
    daemon = docker('info', '--format', '{{json .SecurityOptions}}')
    rootless = 'name=rootless' in daemon
    services = {}
    for unit in UNITS:
        def property_value(prop):
            return run('systemctl', '--user', 'show', unit, '--property='+prop, '--value')
        active = property_value('ActiveState')
        failures = property_value('NRestarts')
        services[unit] = {
            'active': active == 'active',
            'installed': property_value('LoadState') == 'loaded',
            'auto_restarts': int(failures) if failures.isdecimal() else None,
            'result_ok': property_value('Result') == 'success',
            'recent_errors_sampled': len(run('journalctl','--user','--unit',unit,'--priority=err',
                                            '--since=1 hour ago','--lines=20','--output=cat','--no-pager').splitlines()),
        }
    image_matches = {label: docker('image','inspect', image, '--format','{{.Id}}') == image
                     for label,image in [('clamd', SCANNER_IMAGE), ('parser', PARSER_IMAGE)]}
    # Request only metadata needed for this check, excluding environment and command.
    scanner = docker('inspect', SCANNER, '--format',
                     '{{.Image}}|{{.State.Running}}|{{.Config.User}}|{{json .HostConfig}}|{{json .Mounts}}')
    isolated = scanner_isolated(scanner)
    version = ''
    scanner_ping = False
    if rootless and isolated:
        try:
            def scanner_request(action):
                p = bounded_run(['docker','--context','rootless','exec','--user','65532:65532',
                                 SCANNER,'/usr/bin/python3','-c',COMMAND,action],timeout=8)
                return p.stdout.decode('ascii').strip() if p.returncode == 0 else ''
            version = scanner_request('VERSION')
            scanner_ping = scanner_request('PING') == 'PONG'
        except (OSError, ValueError, TimeoutError, subprocess.SubprocessError):
            pass
    fresh = fresh_version(version,dt.datetime.now(dt.timezone.utc))
    usage = docker('stats','--no-stream','--format','{{.MemUsage}}|{{.CPUPerc}}|{{.PIDs}}',SCANNER).split('|') if isolated else []
    usage = dict(zip(('memory','cpu','pids'),usage)) if len(usage)==3 and all(
        len(value)<=40 and all(c in '0123456789.MiBGk% /' for c in value) for value in usage) else None
    return {
        'rootless': rootless, 'services': services, 'expected_images': image_matches,
        'scanner_isolation': isolated, 'scanner_ping': scanner_ping,
        'signature_fresh': fresh, 'signature_version': version if fresh else None,
        'freshclam_active': run('systemctl','show','clamav-freshclam.service','--property=ActiveState','--value') == 'active',
        'gateway_authenticated_ready': health(), 'tunnel_unit_active': services[TUNNEL]['active'],
        'scanner_usage': usage,
        'vpc_connectivity': 'requires_separate_existing_probe',
        'disk_free_mib': shutil.disk_usage(Path.home()).free // 2**20,
        'memory_available_mib': os.sysconf('SC_AVPHYS_PAGES')*os.sysconf('SC_PAGE_SIZE')//2**20,
    }


def ready(state):
    return (state['rootless'] and all(row['active'] for row in state['services'].values())
            and all(state['expected_images'].values()) and state['scanner_isolation']
            and state['scanner_ping'] and state['signature_fresh']
            and state['freshclam_active'] and state['gateway_authenticated_ready'])


def start_existing():
    # Only a registered local user may start services. No installs, sudo,
    # restarts of healthy services, or changes to the existing unit files.
    if os.geteuid() == 0 or any(run('systemctl','--user','show',unit,
                                  '--property=LoadState','--value')!='loaded' for unit in UNITS):
        return False
    for unit in UNITS:
        if run('systemctl','--user','show',unit,'--property=ActiveState','--value') != 'active':
            try:
                subprocess.run(['systemctl','--user','start',unit], stdin=subprocess.DEVNULL,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=40, check=True)
            except (OSError, subprocess.SubprocessError):
                return False
    return True


def hold():
    for attempt in range(6):
        if start_existing() and ready(report()):
            # An ordinary WSL process keeps this user distribution alive.
            # Existing systemd policies remain responsible for service restarts.
            while True:
                time.sleep(60)
        if attempt < 5:
            time.sleep(10)
    return 1


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('action',nargs='?',default='status',choices=('status','start','hold'))
    action=parser.parse_args().action
    if action=='hold':
        runtime=Path('/run/user')/str(os.getuid())
        try:
            fd=os.open(runtime/'neopep-validator-startup.lock',os.O_CREAT|os.O_NOFOLLOW|os.O_WRONLY,0o600)
            with os.fdopen(fd,'w') as lock:
                try:
                    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
                except BlockingIOError:
                    return 0
                return hold()
        except OSError:
            return 1
    if action=='start' and not start_existing():
        print('Falha ao iniciar as unidades já instaladas.')
        return 1
    state=report()
    print(json.dumps(state,ensure_ascii=False,indent=2))
    return 0 if ready(state) else 1


if __name__=='__main__':
    raise SystemExit(main())
