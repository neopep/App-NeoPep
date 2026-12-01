"""Private operational gateway candidate. No installation or gate activation."""
import hashlib
import hmac
import http.server
import os
import re
import socket
import threading
import time

from gateway import LIMITS, POLICY, make_handler

BODY_SECONDS = 8
CONNECTION_SECONDS = 25


class BoundedServer(http.server.ThreadingHTTPServer):
    daemon_threads = True
    block_on_close = False
    request_queue_size = 8

    def __init__(self, address, handler):
        if address[0] != '127.0.0.1':
            raise ValueError('loopback required')
        self.slots = threading.BoundedSemaphore(4)
        super().__init__(address, handler)

    def process_request(self, request, address):
        if not self.slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, address)
        except BaseException:
            self.slots.release()
            raise

    def process_request_thread(self, request, address):
        def expire():
            try:
                request.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
        timer = threading.Timer(CONNECTION_SECONDS, expire)
        timer.daemon = True
        try:
            timer.start()
            super().process_request_thread(request, address)
        finally:
            timer.cancel()
            self.slots.release()

    def handle_error(self, request, address):
        # Never log request content, credentials or raw exceptions.
        pass


def make_operational_handler(secret, *, ready, validate, enabled=lambda: False):
    base = make_handler(secret, 'unused', 'unused', runner=lambda *a: None)
    validation = threading.BoundedSemaphore(1)

    class Handler(base):
        def authorized(self):
            values = self.headers.get_all('Authorization') or []
            return len(values) == 1 and hmac.compare_digest(
                values[0].encode('latin-1'), ('Bearer ' + secret).encode('ascii'))

        def gate(self):
            try:
                return enabled() is True
            except Exception:
                return False

        def do_GET(self):
            if self.path != '/health' or not self.authorized():
                return self.reject(403)
            try:
                ok = ready() is True
            except Exception:
                ok = False
            return self.reply(200 if ok else 503, {
                'ready': ok, 'validationEnabled': self.gate(), 'mode': 'candidate'})

        def do_POST(self):
            if self.path != '/validate' or not self.authorized():
                return self.reject(403)
            if not self.gate():
                return self.reject(503)
            policies = self.headers.get_all('x-neo-validation-policy') or []
            mimes = self.headers.get_all('Content-Type') or []
            lengths = self.headers.get_all('Content-Length') or []
            if (policies != [POLICY] or self.headers.get_all('Transfer-Encoding')
                    or self.headers.get_all('Expect') or len(mimes) != 1
                    or mimes[0] not in LIMITS or len(lengths) != 1
                    or not re.fullmatch(r'[0-9]{1,8}', lengths[0])):
                return self.reject(400)
            mime, size = mimes[0], int(lengths[0])
            if not 0 < size <= LIMITS[mime]:
                return self.reject(413)
            if not validation.acquire(blocking=False):
                return self.reject(503)
            try:
                deadline = time.monotonic() + BODY_SECONDS
                data = bytearray()
                try:
                    while len(data) < size:
                        left = deadline - time.monotonic()
                        if left <= 0:
                            return self.reject(408)
                        self.connection.settimeout(min(3, left))
                        part = self.rfile.read1(min(65536, size - len(data)))
                        if not part:
                            return self.reject(400)
                        data.extend(part)
                except (OSError, ValueError):
                    return self.reject(408)
                self.connection.settimeout(3)
                if not self.gate():
                    return self.reject(503)
                raw = bytes(data)
                expected = {'policy': POLICY, 'mime': mime, 'size': size,
                            'sha256': hashlib.sha256(raw).hexdigest(), 'valid': True,
                            'fullParse': True, 'contentSafety': True}
                try:
                    receipt = validate(mime, raw)
                    valid = (isinstance(receipt, dict) and set(receipt) == set(expected)
                             and all(type(receipt[k]) is type(v) and receipt[k] == v
                                     for k, v in expected.items()))
                except Exception:
                    valid = False
                if not self.gate():
                    return self.reject(503)
                return self.reply(200, expected if valid else {
                    'policy': POLICY, 'valid': False, 'contentSafety': False})
            finally:
                validation.release()

    return Handler


def serve():
    # Future systemd entry point, not called by the existing health-only unit.
    from candidate_service import (credential, docker, scanner_ready, SCANNER,
                                   SCANNER_IMAGE, PARSER_IMAGE, PORT)
    from persistent_gateway import bounded_run
    from persistent_runner import candidate_receipt

    if os.geteuid() == 0:
        raise RuntimeError('regular user required')

    def enabled():
        return (os.environ.get('NEO_VALIDATOR_HOST_HOMOLOGATED') == '1'
                and os.environ.get('NEO_VALIDATOR_VALIDATION_ENABLED') == '1')

    def rootless_run(args, **kwargs):
        if not args or args[0] != 'docker':
            raise ValueError('unexpected runtime command')
        return bounded_run(['docker', '--context', 'rootless', *args[1:]], **kwargs)

    def validate(mime, data):
        info = docker('inspect', '--format', '{{.Id}} {{.Image}} {{.State.Running}}', SCANNER).split()
        if (len(info) != 3 or info[1:] != [SCANNER_IMAGE, 'true']
                or not re.fullmatch(r'[0-9a-f]{64}', info[0])):
            return None
        return candidate_receipt(PARSER_IMAGE, info[0], mime, data, run=rootless_run)

    handler = make_operational_handler(credential(), ready=scanner_ready,
                                       validate=validate, enabled=enabled)
    with BoundedServer(('127.0.0.1', PORT), handler) as server:
        server.serve_forever()


if __name__ == '__main__':
    serve()
