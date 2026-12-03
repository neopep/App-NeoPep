import hashlib
import io
import http.client
import os
from pathlib import Path
import shutil
import subprocess
import sys
import threading
import unittest

from conversion_gateway import POLICY, MAX_INPUT, run_bounded, sandbox_command, with_conversion
from operational_gateway import BoundedServer, make_operational_handler
from validator import jpeg as validate_jpeg
from PIL import Image

HERE = Path(__file__).resolve().parent
SECRET = 'a' * 64
MAGICK = shutil.which('magick')
NODE = shutil.which('node')


def magick(args, raw=b''):
    result = subprocess.run([MAGICK, *args], input=raw, capture_output=True, timeout=8, check=True)
    return result.stdout


@unittest.skipUnless(MAGICK and NODE, 'ImageMagick 7 and Node required')
class Conversion(unittest.TestCase):
    def setUp(self):
        self.enabled = True
        self.wrong_hash = False
        self.calls = 0
        self.started = threading.Event()
        self.resume = threading.Event()
        self.pause = False
        base = make_operational_handler(SECRET, ready=lambda: True,
                                        validate=self.validate, enabled=lambda: True)
        handler = with_conversion(base, convert=self.convert, validate=self.validate,
                                  conversion_enabled=lambda: self.enabled)
        self.server = BoundedServer(('127.0.0.1', 0), handler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def convert(self, mime, raw):
        if self.pause:
            self.started.set()
            self.resume.wait(5)
        local = subprocess.run([NODE, str(HERE/'convert-jpeg.mjs'), mime], input=raw,
                               capture_output=True, timeout=15, env={**os.environ,
                               'MAGICK_CONFIGURE_PATH': str(HERE/'conversion-policy'),
                               'NEO_MAGICK_EXECUTABLE': MAGICK})
        return local.stdout if local.returncode == 0 else None

    def validate(self, mime, jpeg):
        self.calls += 1
        if mime != 'image/jpeg':
            return None
        validate_jpeg(jpeg)
        return {'valid': True, 'fullParse': True, 'contentSafety': True, 'policy': POLICY,
                'mime': mime, 'size': len(jpeg),
                'sha256': '0'*64 if self.wrong_hash else hashlib.sha256(jpeg).hexdigest()}

    def request(self, mime, raw, path='/convert-jpeg', **headers):
        connection = http.client.HTTPConnection('127.0.0.1', self.server.server_port, timeout=18)
        try:
            connection.request('POST', path, raw, {'Authorization': 'Bearer '+SECRET,
                               'Content-Type': mime, 'X-Neo-Validation-Policy': POLICY, **headers})
            response = connection.getresponse()
            return response.status, response.headers, response.read()
        finally:
            connection.close()

    def test_transparency_ratio_hash_and_existing_jpeg_validation(self):
        for mime, fmt in [('image/png', 'PNG'), ('image/webp', 'WEBP')]:
            raw = magick(['-size', '80x40', 'xc:none', '-fill', 'blue', '-draw',
                          'rectangle 0,0 20,20', '-set', 'comment', 'synthetic-media-metadata', fmt+':-'])
            status, headers, jpeg = self.request(mime, raw)
            self.assertEqual(status, 200)
            self.assertEqual(headers['Content-Type'], 'image/jpeg')
            self.assertNotIn(b'synthetic-media-metadata',jpeg)
            self.assertEqual(int(headers['Content-Length']), len(jpeg))
            self.assertEqual(headers['X-Neo-SHA256'], hashlib.sha256(jpeg).hexdigest())
            self.assertNotEqual(headers['X-Neo-SHA256'], hashlib.sha256(raw).hexdigest())
            self.assertEqual(magick(['identify', '-format', '%wx%h', 'JPEG:-'], jpeg), b'80x40')
            pixel = magick(['JPEG:-', '-crop', '1x1+79+39', 'rgb:-'], jpeg)
            self.assertTrue(all(channel >= 250 for channel in pixel))
        self.assertEqual(self.request('image/jpeg', jpeg, '/validate')[0], 200)
        self.assertEqual(self.request('image/jpeg', jpeg)[0], 400)

    def test_webp_orientation_is_applied_before_metadata_removal(self):
        exif = Image.Exif()
        exif[274] = 6
        original = io.BytesIO()
        Image.new('RGB', (80, 40), 'blue').save(original, format='WEBP', exif=exif)
        status, _, jpeg = self.request('image/webp', original.getvalue())
        self.assertEqual(status, 200)
        with Image.open(io.BytesIO(jpeg)) as converted:
            self.assertEqual(converted.size, (40, 80))
            self.assertNotIn(274, converted.getexif())

    def test_auth_gate_corruption_animation_and_limits(self):
        png = magick(['-size', '10x10', 'xc:red', 'PNG:-'])
        self.assertEqual(self.request('image/png', png, Authorization='Bearer wrong')[0], 403)
        self.enabled = False
        self.assertEqual(self.request('image/png', png)[0], 503)
        self.enabled = True
        self.assertEqual(self.request('image/png', png, **{'Content-Length': str(MAX_INPUT+1)})[0], 413)
        crc_corrupt = bytearray(png)
        crc_corrupt[29] ^= 1  # IHDR checksum
        animation = magick(['-size','10x10','xc:red','xc:blue','-delay','10','WEBP:-'])
        huge = magick(['-size','5000x4000','xc:red','PNG:-'])
        for mime, image in [('image/png', png[:-9]), ('image/webp', animation),
                            ('image/png', huge), ('image/webp', png), ('image/png',bytes(crc_corrupt))]:
            self.assertEqual(self.request(mime, image)[0], 422)
        self.assertEqual(self.calls, 0)
        self.wrong_hash = True
        self.assertEqual(self.request('image/png', png)[0], 422)

    def test_conversion_is_single_flight_and_rechecks_gate(self):
        png = magick(['-size','10x10','xc:red','PNG:-'])
        self.pause = True
        replies = []
        active = threading.Thread(target=lambda: replies.append(self.request('image/png',png)[0]),daemon=True)
        active.start()
        try:
            self.assertTrue(self.started.wait(3))
            self.assertEqual(self.request('image/png',png)[0],503)
            self.enabled = False
        finally:
            self.resume.set()
            active.join(8)
        self.assertEqual(replies,[503])
        self.assertEqual(self.calls,0)

    def test_subprocess_timeout_and_output_cap(self):
        self.assertIsNone(run_bounded([sys.executable,'-c','import time;time.sleep(2)'], b'x',.05))
        self.assertIsNone(run_bounded([sys.executable,'-c','import sys;sys.stdout.buffer.write(b"x"*1100000)'],b'x',2))
        command = sandbox_command('sha256:'+'0'*64, 'test', 'image/png')
        self.assertIn('--network=none', command)
        self.assertIn('--read-only', command)
        self.assertIn('--pull=never', command)


if __name__ == '__main__':
    unittest.main()
