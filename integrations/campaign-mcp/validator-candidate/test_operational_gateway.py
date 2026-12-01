import hashlib
import http.client
import json
import threading
import unittest

from gateway import POLICY
from operational_gateway import BoundedServer, make_operational_handler

SECRET = 'a' * 64
DATA = b'synthetic contract only'


def receipt(mime, data):
    return {'policy': POLICY, 'mime': mime, 'size': len(data),
            'sha256': hashlib.sha256(data).hexdigest(), 'valid': True,
            'fullParse': True, 'contentSafety': True}


class OperationalGatewayTests(unittest.TestCase):
    def setUp(self):
        self.enabled = False
        self.ready = True
        self.calls = 0
        self.validator = receipt
        def validate(mime, data):
            self.calls += 1
            return self.validator(mime, data)
        handler = make_operational_handler(SECRET, ready=lambda: self.ready,
                                           validate=validate, enabled=lambda: self.enabled)
        self.server = BoundedServer(('127.0.0.1', 0), handler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self.close)

    def close(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(3)

    def request(self, method='POST', path='/validate', token=SECRET, headers=None):
        conn = http.client.HTTPConnection('127.0.0.1', self.server.server_port, timeout=5)
        try:
            fields = {'Authorization': 'Bearer ' + token, 'Content-Type': 'image/jpeg',
                      'x-neo-validation-policy': POLICY}
            fields.update(headers or {})
            conn.request(method, path, body=DATA if method == 'POST' else None, headers=fields)
            r = conn.getresponse()
            return r.status, json.loads(r.read(2049))
        finally:
            conn.close()

    def test_closed_default_and_health(self):
        self.assertEqual(self.request('GET', '/health'), (200, {
            'ready': True, 'validationEnabled': False, 'mode': 'candidate'}))
        self.assertEqual(self.request()[0], 503)
        self.assertEqual(self.request(token='bad')[0], 403)
        self.ready = False
        self.assertEqual(self.request('GET', '/health')[0], 503)
        self.assertEqual(self.calls, 0)

    def test_protocol_and_limits(self):
        self.enabled = True
        for header in ({'Content-Type': 'video/quicktime'}, {'x-neo-validation-policy': 'wrong'},
                       {'Transfer-Encoding': 'chunked'}, {'Expect': '100-continue'}):
            self.assertEqual(self.request(headers=header)[0], 400)
        self.assertEqual(self.request(headers={'Content-Length': '1048577'})[0], 413)
        self.assertEqual(self.request(path='/other')[0], 403)
        self.assertEqual(self.calls, 0)

    def test_receipt_strict_and_failure_closed(self):
        self.enabled = True
        self.assertEqual(self.request(), (200, receipt('image/jpeg', DATA)))
        for bad in ({'sha256': '0'*64}, {'size': True}, {'valid': 1}, {'extra': 'x'},
                    {'contentSafety': False}, {'mime': 'application/pdf'}):
            self.validator = lambda m, d: {**receipt(m, d), **bad}
            self.assertIs(self.request()[1]['valid'], False)
        self.validator = lambda m, d: None
        self.assertIs(self.request()[1]['valid'], False)
        def fail(m, d):
            raise RuntimeError('fixture failure')
        self.validator = fail
        self.assertIs(self.request()[1]['valid'], False)

    def test_concurrent_validation_and_gate_recheck(self):
        self.enabled = True
        entered, release = threading.Event(), threading.Event()
        def delayed(m, d):
            entered.set()
            release.wait(3)
            return receipt(m, d)
        self.validator = delayed
        results = []
        worker = threading.Thread(target=lambda: results.append(self.request()))
        worker.start()
        try:
            self.assertTrue(entered.wait(2))
            self.assertEqual(self.request()[0], 503)
            self.assertEqual(self.request('GET', '/health')[0], 200)
            self.enabled = False
        finally:
            release.set()
            worker.join(5)
        self.assertEqual(results[0][0], 503)
        self.assertEqual(self.calls, 1)

    def test_loopback_only(self):
        with self.assertRaises(ValueError):
            BoundedServer(('0.0.0.0', 0), object)


if __name__ == '__main__':
    unittest.main()
