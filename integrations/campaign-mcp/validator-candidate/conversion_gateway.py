"""Opt-in extension of the private operational handler, with no listener of its own."""
import hashlib
import os
import re
import selectors
import subprocess
import threading
import time
import uuid

POLICY = 'neopep-media-validation-v1'
MAX_INPUT = 12 * 1024 * 1024
MAX_JPEG = 1024 * 1024
MIMES = ('image/png', 'image/webp')


def sandbox_command(image, name, mime):
    if not re.fullmatch(r'sha256:[a-f0-9]{64}', image) or mime not in MIMES:
        raise ValueError('invalid conversion runtime')
    return ['docker', '--context', 'rootless', 'run', '--rm', '--pull=never',
            '--name', name, '--network=none', '--read-only', '--cap-drop=ALL',
            '--security-opt=no-new-privileges', '--pids-limit=32', '--memory=256m',
            '--memory-swap=256m', '--cpus=1', '--user=65532:65532',
            '--log-driver=none', '--env', 'NEO_REQUIRE_CGROUP_LIMITS=1', '-i', image, mime]


def run_bounded(args, raw, timeout):
    """Bound input, output and elapsed time, including a stalled stdin/stdout."""
    with subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL) as process:
        deadline = time.monotonic() + timeout
        remaining = memoryview(raw)
        output = bytearray()
        try:
            with selectors.DefaultSelector() as selector:
                for stream, event in ((process.stdin, selectors.EVENT_WRITE),
                                      (process.stdout, selectors.EVENT_READ)):
                    os.set_blocking(stream.fileno(), False)
                    selector.register(stream, event)
                while selector.get_map():
                    seconds = deadline - time.monotonic()
                    if seconds <= 0:
                        return None
                    for key, event in selector.select(seconds):
                        stream = key.fileobj
                        try:
                            if event == selectors.EVENT_WRITE:
                                count = os.write(stream.fileno(), remaining[:65536])
                                remaining = remaining[count:]
                                if remaining:
                                    continue
                            else:
                                chunk = os.read(stream.fileno(), min(65536, MAX_JPEG + 1 - len(output)))
                                output.extend(chunk)
                                if len(output) > MAX_JPEG:
                                    return None
                                if chunk:
                                    continue
                        except BlockingIOError:
                            continue
                        selector.unregister(stream)
                        stream.close()
            if remaining or process.wait(timeout=max(0.001, deadline-time.monotonic())) != 0:
                return None
            return bytes(output)
        except (OSError, subprocess.TimeoutExpired):
            return None
        finally:
            if process.poll() is None:
                process.kill()


def make_sandbox_converter(image):
    sandbox_command(image, 'neo-jpeg-preflight', 'image/png')

    def convert(mime, raw):
        name = 'neo-jpeg-' + uuid.uuid4().hex
        try:
            return run_bounded(sandbox_command(image, name, mime), raw, 12)
        finally:
            try:
                subprocess.run(['docker', '--context', 'rootless', 'rm', '-f', name],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=2)
            except (OSError, subprocess.TimeoutExpired):
                pass

    return convert


def with_conversion(base, *, convert, validate, conversion_enabled=lambda: False):
    slot = threading.BoundedSemaphore(1)

    class Handler(base):
        def conversion_ready(self):
            try:
                return self.gate() and conversion_enabled() is True
            except Exception:
                return False

        def do_POST(self):
            if self.path != '/convert-jpeg':
                return super().do_POST()
            if not self.authorized():
                return self.reject(403)
            if not self.conversion_ready():
                return self.reject(503)
            mimes = self.headers.get_all('Content-Type') or []
            lengths = self.headers.get_all('Content-Length') or []
            if (self.headers.get_all('x-neo-validation-policy') != [POLICY] or
                    len(mimes) != 1 or mimes[0] not in MIMES or len(lengths) != 1 or
                    not re.fullmatch(r'[0-9]{1,8}', lengths[0]) or
                    any(self.headers.get_all(name) for name in
                        ('Transfer-Encoding', 'Expect', 'Content-Encoding'))):
                return self.reject(400)
            size = int(lengths[0])
            if not 0 < size <= MAX_INPUT:
                return self.reject(413)
            if not slot.acquire(blocking=False):
                return self.reject(503)
            try:
                data = bytearray()
                deadline = time.monotonic() + 4
                try:
                    while len(data) < size:
                        left = deadline - time.monotonic()
                        if left <= 0:
                            return self.reject(408)
                        self.connection.settimeout(min(3, left))
                        chunk = self.rfile.read1(min(65536, size - len(data)))
                        if not chunk:
                            return self.reject(400)
                        data.extend(chunk)
                except (OSError, ValueError):
                    return self.reject(408)
                self.connection.settimeout(3)
                if not self.conversion_ready():
                    return self.reject(503)
                try:
                    jpeg = convert(mimes[0], bytes(data))
                    if (type(jpeg) is not bytes or not 4 <= len(jpeg) <= MAX_JPEG or
                            not jpeg.startswith(b'\xff\xd8') or not jpeg.endswith(b'\xff\xd9')):
                        return self.reject(422)
                    if not self.conversion_ready():
                        return self.reject(503)
                    digest = hashlib.sha256(jpeg).hexdigest()
                    expected = {'policy': POLICY, 'mime': 'image/jpeg', 'size': len(jpeg),
                                'sha256': digest, 'valid': True, 'fullParse': True,
                                'contentSafety': True}
                    receipt = validate('image/jpeg', jpeg)
                    if (type(receipt) is not dict or receipt.keys() != expected.keys() or
                            any(type(receipt[key]) is not type(value) or receipt[key] != value
                                for key, value in expected.items())):
                        return self.reject(422)
                except Exception:
                    return self.reject(503)
                if not self.conversion_ready():
                    return self.reject(503)
                self.send_response(200)
                self.send_header('Content-Type', 'image/jpeg')
                self.send_header('Content-Length', str(len(jpeg)))
                self.send_header('X-Neo-Validation-Policy', POLICY)
                self.send_header('X-Neo-SHA256', digest)
                self.send_header('Cache-Control', 'no-store')
                self.send_header('Connection', 'close')
                self.end_headers()
                self.wfile.write(jpeg)
                self.close_connection = True
            finally:
                slot.release()

    return Handler
