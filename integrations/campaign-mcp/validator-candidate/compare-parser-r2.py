"""Read-only R1/R2 dependency comparison. No network, service or image changes."""
import json
import re
import sys
from candidate_service import PARSER_IMAGE, docker
from dependency_audit import source_packages
from residual_audit import SAFE, output

def versions(image):
    code = """import json, importlib.metadata as m
from PIL import features
from pathlib import Path
print(json.dumps({'pillow':m.version('Pillow'),'pypdf':m.version('pypdf'),
 'features':{n:features.version(n) for n in features.get_supported()},
 'native_files':sorted(p.name for p in Path('/opt/neo-deps/pillow.libs').glob('*.so*'))}))
"""
    return json.loads(output(SAFE+['--entrypoint','/usr/bin/python3',image,'-c',code]))

def package_set(image):
    return sorted((p['binary'],p['version'],p['source'],p['source_version'])
                  for p in source_packages(image,context='rootless'))

def main():
    security=output(['docker','--context','rootless','info','--format','{{json .SecurityOptions}}'])
    if 'name=rootless' not in security:
        raise RuntimeError('rootless required')
    r1=docker('image','inspect',PARSER_IMAGE,'--format','{{.Id}}')
    r2=docker('image','inspect','neopep-validator:parser-security-r2','--format','{{.Id}}')
    if r1!=PARSER_IMAGE or not re.fullmatch(r'sha256:[a-f0-9]{64}',r2) or r1==r2:
        raise RuntimeError('unexpected image identity')
    a,b=package_set(r1),package_set(r2)
    va,vb=versions(r1),versions(r2)
    same_packages=a==b
    same_native=va==vb
    print('R1_IMAGE',r1)
    print('R2_IMAGE',r2)
    print('R1_PACKAGES',len(a),'R2_PACKAGES',len(b))
    print('R2_PYTHON_DEPENDENCIES',json.dumps({'pillow':vb['pillow'],'pypdf':vb['pypdf']}))
    print('PACKAGE_INVENTORY_EQUAL',str(same_packages).lower())
    print('PYTHON_NATIVE_INVENTORY_EQUAL',str(same_native).lower())
    if not same_packages:
        print('ADDED_OR_CHANGED',json.dumps(sorted(set(b)-set(a))))
        print('REMOVED_OR_CHANGED',json.dumps(sorted(set(a)-set(b))))
    if not same_native:
        print('R2_NATIVE_INVENTORY',json.dumps(vb))
    print('DEPENDENCY_COMPARISON_COMPLETE (not security approval)')
    return 0 if same_packages and same_native else 2

if __name__=='__main__':
    sys.exit(main())
