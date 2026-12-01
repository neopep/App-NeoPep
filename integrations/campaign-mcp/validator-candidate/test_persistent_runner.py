import datetime as dt
import hashlib
import json
import subprocess
import unittest
from types import SimpleNamespace
from persistent_runner import fresh_version, checked_scan, candidate_receipt

NOW=dt.datetime(2026,12,1,12,tzinfo=dt.timezone.utc)
V='ClamAV 1.4.6/28198/Tue Dec  1 06:26:42 2026'

class PersistentTests(unittest.TestCase):
    def test_version_and_response(self):
        self.assertTrue(fresh_version(V,NOW))
        for value in ('ClamAV 1.4.6',V.replace('Dec  1','Nov 28'),V.replace('06:26','23:26'),None):
            self.assertFalse(fresh_version(value,NOW))
        response={'before':V,'after':V,'result':'stream: OK'}
        self.assertTrue(checked_scan(response,NOW))
        for bad in ({**response,'result':'stream: Eicar FOUND'},{**response,'result':'stream: ERROR'},{**response,'after':V.replace('28198','28199')},{**response,'after':None}):
            self.assertFalse(checked_scan(bad,NOW))
    def test_runner_bytes_and_fail_closed(self):
        data=b'fixture'
        stamp=dt.datetime.now(dt.timezone.utc).strftime('%a %b %d %H:%M:%S %Y')
        v='ClamAV 1.4.6/28198/'+stamp
        receipt={'policy':'neopep-media-validation-v1','mime':'image/jpeg','size':len(data),
                 'sha256':hashlib.sha256(data).hexdigest(),'fullParse':True,'valid':False,'contentSafety':False}
        for mode in ('ok','hash','parser_error','scanner_error','malware','timeout','bad_json'):
            calls=[]
            def runner(args,**kw):
                calls.append(args[1])
                if args[1]=='rm': return SimpleNamespace(returncode=0)
                self.assertEqual(kw['input'],data)
                if args[1]=='run':
                    self.assertIn('--network=none',args)
                    self.assertIn('--read-only',args)
                    self.assertIn('--cap-drop=ALL',args)
                    value={**receipt,'sha256':'0'*64} if mode=='hash' else receipt
                    return SimpleNamespace(returncode=int(mode=='parser_error'),stdout=json.dumps(value).encode())
                if mode=='timeout': raise subprocess.TimeoutExpired(args,8)
                response={'before':v,'after':v,'result':'stream: Eicar FOUND' if mode=='malware' else 'stream: OK'}
                return SimpleNamespace(returncode=int(mode=='scanner_error'),stdout=b'not json' if mode=='bad_json' else json.dumps(response).encode())
            result=candidate_receipt('sha256:'+'a'*64,'b'*64,'image/jpeg',data,run=runner)
            self.assertEqual(bool(result),mode=='ok')
            self.assertEqual(calls[-1],'rm')
            if mode in ('hash','parser_error'): self.assertNotIn('exec',calls)
        self.assertIsNone(candidate_receipt('latest','b'*64,'image/jpeg',data))
if __name__=='__main__': unittest.main()
