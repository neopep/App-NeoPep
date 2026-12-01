"""Host-only smoke test: ephemeral parser and persistent scanner, synthetic files only."""
import hashlib
import json
import subprocess
import time
from persistent_runner import candidate_receipt

IMAGE = 'neopep-validator:candidate'
SCANNER = 'neopep-clamd-test'
SAFE = ['docker', 'run', '--rm', '-i', '--pull=never', '--network=none',
        '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges',
        '--memory=768m', '--memory-swap=768m', '--cpus=1', '--pids-limit=64',
        '--user=65532:65532', '--log-driver=none',
        '--tmpfs', '/tmp:rw,noexec,nosuid,nodev,size=64m']

FIXTURES = {
    'image/jpeg': "import sys; from PIL import Image; Image.new('RGB',(64,64),'blue').save(sys.stdout.buffer,format='JPEG')",
    'application/pdf': "import io, sys; from pypdf import PdfWriter; w=PdfWriter(); w.add_blank_page(width=100,height=100); b=io.BytesIO(); w.write(b); sys.stdout.buffer.write(b.getvalue())",
    'video/mp4': "import sys, subprocess; from pathlib import Path; p='/tmp/synthetic.mp4'; subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=c=blue:s=64x64:r=10','-t','1','-c:v','libx264','-threads','1','-pix_fmt','yuv420p','-movflags','+faststart',p],check=True); sys.stdout.buffer.write(Path(p).read_bytes())",
}

def run(args, data=b'', timeout=15):
    return subprocess.run(args, input=data, capture_output=True, timeout=timeout, check=False)

def parser(image, mime, data):
    return run(SAFE + ['--entrypoint','/usr/bin/python3',image,'/opt/neo/validator.py',mime],data)

def main():
    image = subprocess.check_output(['docker','image','inspect',IMAGE,'--format','{{.Id}}'],text=True).strip()
    scanner_id = subprocess.check_output(['docker','inspect',SCANNER,'--format','{{.Id}}'],text=True).strip()
    for mime, source in FIXTURES.items():
        fixture = run(SAFE + ['--entrypoint','/usr/bin/python3',image,'-c',source], timeout=30)
        if fixture.returncode or not fixture.stdout:
            raise RuntimeError(mime+' fixture failed: '+fixture.stderr.decode(errors='replace')[-2000:])
        data = fixture.stdout
        start = time.monotonic()
        result = parser(image,mime,data)
        if result.returncode or len(result.stdout)>2048:
            raise RuntimeError(mime+' parser failed: '+result.stdout.decode(errors='replace')[:500])
        receipt = json.loads(result.stdout)
        expected = {'policy':'neopep-media-validation-v1','mime':mime,'size':len(data),
                    'sha256':hashlib.sha256(data).hexdigest(),'fullParse':True,
                    'valid':False,'contentSafety':False}
        if any(receipt.get(k)!=v for k,v in expected.items()):
            raise RuntimeError(mime+' unexpected parser receipt')
        scan = run(['docker','exec','-i',SCANNER,'clamdscan','--config-file=/etc/neo-clamd.conf',
                    '--stream','--stdout','-'],data,timeout=8)
        if scan.returncode or scan.stderr.strip() or b'stream: OK' not in scan.stdout.splitlines() or b'Infected files: 0' not in scan.stdout.splitlines():
            raise RuntimeError(mime+' scanner failed: '+scan.stdout.decode(errors='replace')[:500])
        print(f'{mime}: structure + scan OK ({len(data)} bytes, {time.monotonic()-start:.3f}s)',flush=True)
        malformed = parser(image,mime,data+b'NEO_INVALID_TRAILER')
        if malformed.returncode != 1 or json.loads(malformed.stdout).get('fullParse') is not False:
            raise RuntimeError(mime+' malformed fixture not rejected')
        print(f'{mime}: trailing bytes rejected',flush=True)
        start = time.monotonic()
        integrated = candidate_receipt(image,scanner_id,mime,data)
        if not integrated or integrated.get('sha256') != hashlib.sha256(data).hexdigest():
            raise RuntimeError(mime+' persistent runner refused clean fixture')
        if candidate_receipt(image,scanner_id,mime,data+b'NEO_INVALID_TRAILER') is not None:
            raise RuntimeError(mime+' persistent runner accepted malformed fixture')
        print(f'{mime}: persistent runner OK; malformed rejected ({time.monotonic()-start:.3f}s for both)',flush=True)
    print('SYNTHETIC_SMOKE_OK (not an authorization to enable uploads)')

if __name__ == '__main__':
    main()
