"""Independent loopback contract tests. Synthetic bytes and scanner doubles only."""
from contextlib import contextmanager
import hashlib
import http.client
from http.server import ThreadingHTTPServer
import threading
import unittest

from gateway import LIMITS, POLICY, make_handler

SECRET = 'c'*64


@contextmanager
def local_gateway(runner):
    server=ThreadingHTTPServer(('127.0.0.1',0),make_handler(SECRET,'fixture','fixture',runner))
    worker=threading.Thread(target=server.serve_forever,kwargs={'poll_interval':.02},daemon=True)
    worker.start()
    try:
        yield server.server_port
    finally:
        server.shutdown()
        server.server_close()
        worker.join(timeout=1)


def request(port,mime,body,*,length=None,secret=SECRET):
    conn=http.client.HTTPConnection('127.0.0.1',port,timeout=5)
    try:
        conn.request('POST','/validate',body,{'Authorization':'Bearer '+secret,'Content-Type':mime,
                     'x-neo-validation-policy':POLICY,'Content-Length':str(len(body) if length is None else length)})
        response=conn.getresponse()
        return response.status,response.read()
    finally:
        conn.close()


class ValidatorBoundaries(unittest.TestCase):
    def test_exact_limits_and_larger_reject_before_processing(self):
        received=[]
        def digest(image, db, mime, data):
            received.append((mime,len(data)))
            return {'sha256':hashlib.sha256(data).hexdigest()}
        with local_gateway(digest) as port:
            for mime,limit in LIMITS.items():
                with self.subTest(mime=mime):
                    self.assertEqual(request(port,mime,b'x'*(limit-1))[0],200)
                    self.assertEqual(request(port,mime,b'x'*limit)[0],200)
                    self.assertEqual(request(port,mime,b'',length=limit+1)[0],413)
            self.assertEqual(request(port,'video/quicktime',b'synthetic')[0],400)
            self.assertEqual(request(port,'image/png',b'synthetic')[0],400)
            self.assertEqual(request(port,'image/jpeg',b'x',secret='invalid')[0],403)
        self.assertEqual(len(received),6)

    def test_concurrency_and_recovery(self):
        entered=threading.Event()
        release=threading.Event()
        results=[]
        def scanner(image, db, mime, data):
            entered.set()
            release.wait(3)
            return None
        with local_gateway(scanner) as port:
            first=threading.Thread(target=lambda:results.append(request(port,'image/jpeg',b'synthetic')))
            first.start()
            try:
                self.assertTrue(entered.wait(2))
                self.assertEqual(request(port,'image/jpeg',b'concurrent')[0],503)
            finally:
                release.set()
                first.join(timeout=5)
            self.assertEqual(len(results),1)
            self.assertIn(b'"contentSafety":false',results[0][1])
            self.assertEqual(request(port,'image/jpeg',b'new-job')[0],200)

    def test_interrupted_body_does_not_reach_scanner(self):
        calls=[]
        with local_gateway(lambda *args:calls.append(args)) as port:
            conn=http.client.HTTPConnection('127.0.0.1',port,timeout=3)
            conn.request('POST','/validate',b'partial',{'Authorization':'Bearer '+SECRET,'Content-Type':'image/jpeg',
                         'x-neo-validation-policy':POLICY,'Content-Length':'60'})
            import socket
            conn.sock.shutdown(socket.SHUT_WR)
            try:
                self.assertEqual(conn.getresponse().status,400)
            finally:
                conn.close()
        self.assertEqual(calls,[])


class PatchedParserTests(unittest.TestCase):
    def test_mp4_guard_precedes_native_processing(self):
        import runpy
        from pathlib import Path
        import subprocess
        from tempfile import TemporaryDirectory
        from unittest.mock import patch

        home=Path(__file__).resolve().parent
        with TemporaryDirectory() as path:
            parser=Path(path)/'validator.py'
            parser.write_bytes((home/'validator.py').read_bytes())
            subprocess.run(['git','apply',str(home/'mp4-parser-security-r2.patch')],cwd=path,check=True)
            module=runpy.run_path(str(parser))
            probe=module['mp4'].__globals__
            with patch.dict(probe,{'command':lambda *a: self.fail('native parser called before encryption guard')}):
                with self.assertRaises(module['Rejected']):
                    module['mp4'](b'pssh')

    def test_valid_and_truncated_synthetic_files(self):
        import importlib.util
        import sys
        import subprocess
        import shutil
        from tempfile import TemporaryDirectory
        from host_smoke import FIXTURES
        from validator import inspect

        for mime,source in FIXTURES.items():
            with self.subTest(mime=mime):
                required={'image/jpeg':'PIL','application/pdf':'pypdf'}.get(mime)
                if required and importlib.util.find_spec(required) is None:
                    self.skipTest(required+' unavailable')
                if mime=='video/mp4':
                    if not shutil.which('ffmpeg') or not shutil.which('ffprobe'):
                        self.skipTest('FFmpeg tools unavailable')
                    source=source.replace('/tmp/synthetic.mp4','synthetic.mp4')
                with TemporaryDirectory() as cwd:
                    data=subprocess.check_output([sys.executable,'-c',source],cwd=cwd,timeout=15)
                self.assertEqual(inspect(mime,data)['sha256'],hashlib.sha256(data).hexdigest())
                with self.assertRaises(Exception):
                    inspect(mime,data[:len(data)//2])
                with self.assertRaises(Exception):
                    other='application/pdf' if mime=='image/jpeg' else 'image/jpeg'
                    inspect(other,data)
