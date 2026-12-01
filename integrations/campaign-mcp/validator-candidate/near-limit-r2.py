"""R2 near-limit synthetic parser + scanner acceptance; no live service changes."""
import hashlib
import subprocess
import time

import host_smoke
from candidate_service import SCANNER, SCANNER_IMAGE, docker, scanner_ready
from persistent_gateway import bounded_run
from persistent_runner import candidate_receipt

R2 = 'sha256:973fc05933a3c88cdd34d26f939f4b42a9001e373f370a972f792895af22229f'
MIN_SIZE = 4 * 1024 * 1024
MAX_SIZE = 5 * 1024 * 1024

FIXTURES = {
    'application/pdf': """
import io,sys
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, NameObject
w=PdfWriter()
p=w.add_blank_page(width=100,height=100)
s=DecodedStreamObject()
# Legal bounded PDF comments; tests byte volume, not worst-case rendering.
s.set_data((b'% '+b'x'*1021+b'\\n')*4608+b'q Q\\n')
p[NameObject('/Contents')]=w._add_object(s)
b=io.BytesIO()
w.write(b)
sys.stdout.buffer.write(b.getvalue())
""",
    'video/mp4': """
import sys,subprocess
from pathlib import Path
p='/tmp/near-limit.mp4'
# Synthetic CBR, no private media. Filler tests byte volume, not maximal complexity.
for bitrate in ('4800k','5000k','5200k'):
 r=subprocess.run(['ffmpeg','-y','-v','error','-f','lavfi','-i','testsrc2=s=640x360:r=24',
  '-t','8','-c:v','libx264','-preset','ultrafast','-threads','1','-pix_fmt','yuv420p',
  '-b:v',bitrate,'-minrate',bitrate,'-maxrate',bitrate,'-bufsize',bitrate,
  '-x264-params','nal-hrd=cbr','-movflags','+faststart',p],
  stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=20)
 if r.returncode==0 and Path(p).is_file() and 4194304<=Path(p).stat().st_size<=5242880:
  sys.stdout.buffer.write(Path(p).read_bytes())
  break
else: raise RuntimeError('fixture size or encoder unavailable')
"""
}

def rootless_run(args, **kwargs):
    if args[0] != 'docker':
        raise RuntimeError('unexpected command')
    return bounded_run(['docker', '--context', 'rootless', *args[1:]], **kwargs)

def require(ok, message):
    if not ok:
        raise RuntimeError(message)

def main():
    require(docker('image', 'inspect', 'neopep-validator:parser-security-r2', '--format', '{{.Id}}') == R2, 'R2 image differs from reviewed ID')
    require(scanner_ready(), 'persistent scanner unavailable')
    for mime, source in FIXTURES.items():
        fixture = host_smoke.run(['docker', '--context', 'rootless', *host_smoke.SAFE[1:],
            '--entrypoint', '/usr/bin/python3', R2, '-c', source], timeout=75)
        require(fixture.returncode == 0, 'synthetic fixture creation failed: ' + mime)
        data = fixture.stdout
        require(MIN_SIZE <= len(data) <= MAX_SIZE, 'fixture outside expected interval: ' + mime)
        scanner = docker('inspect', '--format', '{{.Id}} {{.Image}} {{.State.Running}}', SCANNER).split()
        require(len(scanner) == 3 and scanner[1:] == [SCANNER_IMAGE, 'true'], 'scanner identity changed')
        start = time.monotonic()
        receipt = candidate_receipt(R2, scanner[0], mime, data, run=rootless_run)
        require(receipt is not None and receipt.get('valid') is True and receipt.get('fullParse') is True
                and receipt.get('contentSafety') is True and receipt.get('mime') == mime
                and receipt.get('size') == len(data) and receipt.get('sha256') == hashlib.sha256(data).hexdigest(),
                'near-limit validation rejected: ' + mime)
        print('R2_NEAR_LIMIT_OK', mime, len(data), 'bytes', 'elapsed_seconds', round(time.monotonic()-start, 3), flush=True)
    require(scanner_ready(), 'persistent scanner no longer ready')
    print('R2_NEAR_LIMIT_COMPLETE (synthetic parser/scanner only; live service unchanged)', flush=True)

if __name__ == '__main__':
    main()
