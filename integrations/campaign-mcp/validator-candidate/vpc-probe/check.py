"""Local client for the dedicated VPC remote-binding probe. Never prints secrets."""
import http.client
import json
import os
from pathlib import Path
import re
import stat

path = Path.home()/'.config'/'neopep-validator'/'candidate-health.secret'
with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW)) as stream:
    info = os.fstat(stream.fileno())
    if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise SystemExit('Unsafe health secret permissions')
    token = stream.read(128).strip()
if not re.fullmatch('[a-f0-9]{64}', token):
    raise SystemExit('Invalid health credential')
conn = http.client.HTTPConnection('127.0.0.1', 8789, timeout=60)
try:
    conn.request('GET', '/probe', headers={'Authorization': 'Bearer '+token})
    response = conn.getresponse()
    payload = response.read(4097)
    if len(payload) > 4096:
        raise SystemExit('Oversized response')
    result = json.loads(payload)
    # Display only known booleans/status codes, never arbitrary response content.
    expected = {'ok': True, 'denied': 403, 'health': 200, 'uploads': 503,
                'ready': True, 'validationEnabled': False}
    if response.status != 200 or result != expected:
        print('PRIVATE_VPC_PROBE_FAILED', 'HTTP', response.status)
        for key in ('denied', 'health', 'uploads'):
            if type(result.get(key)) is int:
                print(key, result[key])
        raise SystemExit(1)
    print('PRIVATE_VPC_HEALTH_OK (authenticated; uploads remain blocked)')
finally:
    conn.close()
