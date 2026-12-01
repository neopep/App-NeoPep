"""Local synthetic HTTP acceptance; no live service or upload gate."""
import hashlib
import http.client
import http.server
import json
import secrets
import subprocess
import sys
import threading

import host_smoke
from gateway import POLICY
from persistent_gateway import bounded_run, make_persistent_handler

SCANNER='neopep-clamd-147-test'
PARSER='neopep-validator:parser-audit'


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def verify_output_bounds():
    def invoke(source, **kw):
        return bounded_run([sys.executable,'-c',source], **kw)
    data=b'x'*100000
    r=invoke('import sys,hashlib; print(hashlib.sha256(sys.stdin.buffer.read()).hexdigest())',input=data)
    require(r.returncode==0 and r.stdout.strip().decode()==hashlib.sha256(data).hexdigest(),'pipe transfer failed')
    require(len(invoke('import sys; sys.stdout.write("x"*2048)').stdout)==2048,'output boundary failed')
    try:
        invoke('import sys; sys.stdout.write("x"*100000)')
    except ValueError:
        pass
    else:
        raise RuntimeError('output overflow not rejected')
    try:
        invoke('import time; time.sleep(10)',timeout=0.2)
    except subprocess.TimeoutExpired:
        pass
    else:
        raise RuntimeError('subprocess timeout not enforced')
    print('BOUNDED_SUBPROCESS_OK',flush=True)


def main():
    require(subprocess.check_output(['docker','context','show'],text=True).strip()=='rootless','rootless context required')
    verify_output_bounds()
    image=subprocess.check_output(['docker','image','inspect',PARSER,'--format','{{.Id}}'],text=True).strip()
    scanner=subprocess.check_output(['docker','inspect',SCANNER,'--format','{{.Id}}'],text=True).strip()
    secret=secrets.token_hex(32)
    handler=make_persistent_handler(secret,image,scanner)
    server=http.server.HTTPServer(('127.0.0.1',0),handler)
    thread=threading.Thread(target=server.serve_forever,daemon=True)
    thread.start()

    def post(mime,data,*,token=secret,policy=POLICY,path='/validate',length=None):
        conn=http.client.HTTPConnection('127.0.0.1',server.server_port,timeout=25)
        headers={'Authorization':'Bearer '+token,'Content-Type':mime,
                 'x-neo-validation-policy':policy,
                 'Content-Length':str(len(data) if length is None else length)}
        try:
            conn.request('POST',path,body=data,headers=headers)
            response=conn.getresponse()
            payload=response.read(4097)
            require(len(payload)<=4096,'HTTP output too large')
            return response.status,json.loads(payload)
        finally:
            conn.close()

    try:
        require(post('image/jpeg',b'x',token='wrong')[0]==403,'unauthorized accepted')
        require(post('image/jpeg',b'x',path='/other')[0]==403,'wrong path accepted')
        require(post('image/jpeg',b'x',policy='wrong')[0]==400,'wrong policy accepted')
        require(post('image/png',b'x')[0]==400,'unsupported MIME accepted')
        require(post('image/jpeg',b'',length=1048577)[0]==413,'oversize accepted')
        print('HTTP_AUTH_LIMITS_OK',flush=True)
        for mime,source in host_smoke.FIXTURES.items():
            fixture=host_smoke.run(host_smoke.SAFE+['--entrypoint','/usr/bin/python3',image,'-c',source],timeout=30)
            require(fixture.returncode==0 and fixture.stdout,'fixture creation failed: '+mime)
            data=fixture.stdout
            status,body=post(mime,data)
            expected={'policy':POLICY,'mime':mime,'size':len(data),
                      'sha256':hashlib.sha256(data).hexdigest(),
                      'valid':True,'fullParse':True,'contentSafety':True}
            require(status==200 and body==expected,'valid fixture failed: '+mime)
            status,body=post(mime,data+b'NEO_INVALID_TRAILER')
            require(status==200 and body.get('valid') is False and body.get('contentSafety') is False,'malformed fixture accepted: '+mime)
            print('HTTP_MEDIA_OK',mime,flush=True)
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)
    print('PERSISTENT_GATEWAY_LOCAL_OK (no live service or upload authorization)',flush=True)


if __name__=='__main__':
    main()
