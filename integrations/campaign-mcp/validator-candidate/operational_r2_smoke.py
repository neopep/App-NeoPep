"""Isolated R2 operational gateway acceptance. Never touches the live listener."""
import hashlib
import http.client
import json
import re
import secrets
import subprocess
import threading
import time

import host_smoke
from candidate_service import SCANNER, SCANNER_IMAGE, docker, scanner_ready
from gateway import POLICY
from operational_gateway import BoundedServer, make_operational_handler
from persistent_gateway import bounded_run
from persistent_runner import candidate_receipt


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def main():
    require(scanner_ready(), 'persistent scanner not ready')
    image = docker('image', 'inspect', 'neopep-validator:parser-security-r2', '--format', '{{.Id}}')
    require(re.fullmatch(r'sha256:[a-f0-9]{64}', image), 'R2 image missing')
    def rootless_run(args, **kwargs):
        require(args[0] == 'docker', 'unexpected runtime command')
        return bounded_run(['docker', '--context', 'rootless', *args[1:]], **kwargs)

    def validate(mime, data):
        scanner = docker('inspect', '--format', '{{.Id}} {{.Image}} {{.State.Running}}', SCANNER).split()
        if len(scanner) != 3 or scanner[1:] != [SCANNER_IMAGE, 'true']:
            return None
        return candidate_receipt(image, scanner[0], mime, data, run=rootless_run)

    secret = secrets.token_hex(32)
    enabled = False
    server = BoundedServer(('127.0.0.1', 0), make_operational_handler(
        secret, ready=scanner_ready, validate=validate, enabled=lambda: enabled))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    def request(method, path, data=None, mime='image/jpeg', token=secret):
        conn = http.client.HTTPConnection('127.0.0.1', server.server_port, timeout=30)
        try:
            conn.request(method, path, body=data, headers={
                'Authorization': 'Bearer ' + token, 'Content-Type': mime,
                'x-neo-validation-policy': POLICY})
            response = conn.getresponse()
            raw = response.read(2049)
            require(len(raw) <= 2048, 'oversized receipt')
            return response.status, json.loads(raw)
        finally:
            conn.close()

    try:
        require(request('GET', '/health')[0] == 200, 'health failed')
        require(request('POST', '/validate', b'x')[0] == 503, 'closed gate failed')
        require(request('POST', '/validate', b'x', token='invalid')[0] == 403, 'auth failed')
        enabled = True  # only this temporary loopback test; never a real service gate
        fixtures = dict(host_smoke.FIXTURES)
        # Larger valid JPEG, deterministic random pixels; aim for 0.7–1 MiB.
        fixtures['large_jpeg'] = """import sys,io,random
from PIL import Image
im=Image.frombytes('RGB',(1024,1024),random.Random(7).randbytes(3*1024*1024))
for q in (95,93,91,89,87,85,80):
 b=io.BytesIO(); im.save(b,format='JPEG',quality=q)
 if 734003 <= len(b.getvalue()) <= 1048576:
  sys.stdout.buffer.write(b.getvalue()); break
else: raise RuntimeError('fixture size')
"""
        for label, source in fixtures.items():
            mime = 'image/jpeg' if label == 'large_jpeg' else label
            fixture = host_smoke.run(['docker', '--context', 'rootless', *host_smoke.SAFE[1:],
                '--entrypoint', '/usr/bin/python3', image, '-c', source], timeout=30)
            require(fixture.returncode == 0 and fixture.stdout, 'fixture creation failed: ' + label)
            data = fixture.stdout
            start = time.monotonic()
            status, body = request('POST', '/validate', data, mime)
            expected = {'policy': POLICY, 'mime': mime, 'size': len(data),
                        'sha256': hashlib.sha256(data).hexdigest(), 'valid': True,
                        'fullParse': True, 'contentSafety': True}
            require(status == 200 and body == expected, 'validation failed: ' + label)
            if label != 'large_jpeg':
                status, body = request('POST', '/validate', data+b'NEO_INVALID_TRAILER', mime)
                require(status == 200 and body.get('valid') is False, 'malformed accepted: ' + label)
            print('R2_OPERATIONAL_MEDIA_OK', label, len(data), 'bytes', flush=True)
            print('elapsed_seconds', round(time.monotonic()-start, 3), flush=True)
        enabled = False
        require(request('POST', '/validate', b'x')[0] == 503, 'gate reclosure failed')
    finally:
        enabled = False
        server.shutdown()
        server.server_close()
        thread.join(5)
    print('R2_OPERATIONAL_GATEWAY_OK (isolated; live service unchanged)', flush=True)


if __name__ == '__main__':
    main()
