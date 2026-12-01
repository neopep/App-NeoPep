"""Read-only inventory of exact R1 artifacts and relevant host packages."""
import argparse
import json
import subprocess

from candidate_service import PARSER_IMAGE, SCANNER_IMAGE
from dependency_audit import TRACKER, assess, fetch, source_packages

SAFE = ['docker', '--context', 'rootless', 'run', '--rm', '--pull=never',
        '--network=none', '--read-only', '--cap-drop=ALL',
        '--security-opt=no-new-privileges', '--user=65532:65532', '--memory=256m',
        '--memory-swap=256m', '--cpus=1', '--pids-limit=64', '--log-driver=none']


def output(args):
    return subprocess.check_output(args, stderr=subprocess.DEVNULL, text=True, timeout=30).strip()


def inventory():
    security = output(['docker','--context','rootless','info','--format','{{json .SecurityOptions}}'])
    if 'name=rootless' not in security:
        raise ValueError('rootless unavailable')
    inventory = {}
    for label, image in [('parser', PARSER_IMAGE), ('scanner', SCANNER_IMAGE)]:
        if output(['docker','--context','rootless','image','inspect',image,'--format','{{.Id}}']) != image:
            raise ValueError('R1 image unavailable')
        # The existing dpkg inventory uses the selected context. Pin it for this process.
        inventory[label] = {'id': image, 'packages': source_packages(image, context='rootless')}
    source = """import json
from pathlib import Path
from PIL import features
print(json.dumps({'features':{name:features.version(name) for name in features.get_supported()},
 'native_files':sorted(p.name for p in Path('/opt/neo-deps/pillow.libs').glob('*.so*'))}))
"""
    inventory['parser']['pillow_native'] = json.loads(output(SAFE+['--entrypoint','/usr/bin/python3',PARSER_IMAGE,'-c',source]))
    inventory['scanner']['dynamic_libraries'] = output(SAFE+['--entrypoint','/usr/bin/ldd',SCANNER_IMAGE,'/usr/sbin/clamd']).splitlines()
    inventory['host'] = {}
    for package in ('libc6','libssl3t64','python3','systemd','docker-ce','docker-ce-rootless-extras','clamav-freshclam','cloudflared'):
        try:
            inventory['host'][package] = output(['dpkg-query','-W','-f=${Version}',package])
        except (OSError, subprocess.SubprocessError):
            inventory['host'][package] = None
    return inventory


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--inventory-only',action='store_true')
    args = parser.parse_args()
    try:
        data = inventory()
    except (OSError, ValueError, subprocess.SubprocessError):
        print('INVENTÁRIO INDISPONÍVEL: confira Docker rootless e os IDs locais R1.')
        return 1
    data['status'] = 'review_required'
    for label in ('parser','scanner'):
        data[label]['package_count'] = len(data[label]['packages'])
    if not args.inventory_only:
        try:
            advisories, digest = fetch(TRACKER,128*1024*1024)
            data['tracker'] = {'sha256':digest,'status':'available'}
            for label in ('parser','scanner'):
                checked = assess(data[label]['packages'],advisories)
                data[label]['findings_requiring_review'] = checked['findings_requiring_review']
                data[label]['sources_without_tracker_entry'] = checked['sources_without_tracker_entry']
        except (OSError, ValueError):
            data['tracker'] = {'status':'unavailable'}
    print(json.dumps(data,ensure_ascii=False,indent=2))
    return int(not args.inventory_only and data.get('tracker',{}).get('status')!='available')


if __name__=='__main__':
    raise SystemExit(main())
