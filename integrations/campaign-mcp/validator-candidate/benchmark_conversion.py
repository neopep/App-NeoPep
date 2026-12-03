"""Loopback-only timing using the real converter and JPEG parser, without ClamAV."""
import http.client
import io
import json
import random
from threading import Thread
from time import perf_counter

from PIL import Image
from test_conversion_gateway import Conversion, POLICY, SECRET


class TimedConversion(Conversion):
    def convert(self, mime, raw):
        start = perf_counter()
        try:
            return super().convert(mime, raw)
        finally:
            self.conversion_ms = (perf_counter() - start) * 1000

    def validate(self, mime, jpeg):
        start = perf_counter()
        try:
            return super().validate(mime, jpeg)
        finally:
            self.parser_ms = (perf_counter() - start) * 1000


def fixtures():
    for width, height, label in [(640, 360, 'small'), (1920, 1080, 'large')]:
        # Seeded noise stresses output size, without using user images.
        image = Image.frombytes('RGB', (width, height), random.Random(17).randbytes(width * height * 3))
        if label == "large":
            image = image.resize((960, 540), Image.Resampling.BOX).resize((width, height))
        for format in ('JPEG', 'PNG', 'WEBP'):
            output = io.BytesIO()
            image.save(output, format=format, quality=70)
            yield label, format.lower(), output.getvalue()


def main():
    fixture = TimedConversion()
    fixture.setUp()
    try:
        rows = []
        for label, kind, data in fixtures():
            for _ in range(3):
                fixture.conversion_ms = fixture.parser_ms = 0
                start = perf_counter()
                status, _, output = fixture.request('image/'+kind, data,
                    '/validate' if kind == 'jpeg' else '/convert-jpeg')
                elapsed = (perf_counter() - start) * 1000
                if status != 200:
                    raise RuntimeError(f'{label} {kind}: HTTP {status}')
                rows.append({'fixture':label, 'mime':'image/'+kind, 'input_bytes':len(data),
                             'response_bytes':len(output), 'http_total_ms':round(elapsed,2),
                             'conversion_ms':round(fixture.conversion_ms,2),
                             'jpeg_parser_ms':round(fixture.parser_ms,2),
                             'other_http_ms':round(max(0,elapsed-fixture.conversion_ms-fixture.parser_ms),2)})
        _, _, png = next(row for row in fixtures() if row[1] == 'png')
        fixture.pause = True
        active = Thread(target=lambda: fixture.request('image/png',png),daemon=True)
        active.start()
        try:
            if not fixture.started.wait(3):
                raise RuntimeError('conversion slot never acquired')
            start = perf_counter()
            busy = fixture.request('image/png',png)[0]
            busy_ms = (perf_counter()-start)*1000
            if busy != 503:
                raise RuntimeError(f'busy response: HTTP {busy}')
        finally:
            fixture.resume.set()
            active.join(8)
        connection = http.client.HTTPConnection('127.0.0.1',fixture.server.server_port,timeout=8)
        try:
            connection.putrequest('POST','/convert-jpeg')
            for key,value in {'Authorization':'Bearer '+SECRET, 'X-Neo-Validation-Policy': POLICY,
                              'Content-Type':'image/png', 'Content-Length':str(len(png))}.items():
                connection.putheader(key,value)
            connection.endheaders()
            start = perf_counter()
            connection.send(png[:32])
            stalled = connection.getresponse()
            stalled.read()
            stalled_ms = (perf_counter()-start)*1000
            if stalled.status != 408:
                raise RuntimeError(f'partial request: HTTP {stalled.status}')
        finally:
            connection.close()
        print(json.dumps({'scanner':'simulated_receipt_real_jpeg_parser', 'measurements':rows,
              'busy_ms':round(busy_ms,2),'partial_body_timeout_ms':round(stalled_ms,2)},indent=2))
    finally:
        fixture.doCleanups()


if __name__ == '__main__':
    main()
