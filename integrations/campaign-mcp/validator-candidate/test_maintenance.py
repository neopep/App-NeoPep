import contextlib
import io
import subprocess
import unittest
from unittest.mock import patch

import maintenance


class MaintenanceTests(unittest.TestCase):
    def test_absent_units_never_start(self):
        with patch.object(maintenance.os,'geteuid',return_value=1000), patch.object(maintenance,'run',return_value='not-found'), patch.object(maintenance.subprocess,'run') as process:
            self.assertFalse(maintenance.start_existing())
            process.assert_not_called()

    def test_start_preserves_active_services(self):
        def status(*args):
            if '--property=LoadState' in args:
                return 'loaded'
            return 'inactive' if maintenance.HTTP_UNIT in args else 'active'
        with patch.object(maintenance.os,'geteuid',return_value=1000), patch.object(maintenance,'run',side_effect=status), patch.object(maintenance.subprocess,'run') as process:
            self.assertTrue(maintenance.start_existing())
            self.assertEqual(process.call_args.args[0],['systemctl','--user','start',maintenance.HTTP_UNIT])

    def test_retries_are_bounded(self):
        with patch.object(maintenance,'start_existing',return_value=False) as start, patch.object(maintenance.time,'sleep') as wait:
            self.assertEqual(maintenance.hold(),1)
            self.assertEqual(start.call_count,6)
            self.assertEqual(wait.call_count,5)

    def test_gateway_errors_do_not_print_secret(self):
        with patch.object(maintenance,'credential',return_value='private-secret'), patch.object(maintenance.http.client,'HTTPConnection') as constructor:
            response=constructor.return_value.getresponse.return_value
            response.status=200
            response.read.return_value=b'{"ready":true}'
            self.assertTrue(maintenance.health())
            response.read.return_value=b'{"ready":false,"token":"private-secret"}'
            stream=io.StringIO()
            with contextlib.redirect_stdout(stream):
                self.assertFalse(maintenance.health())
            self.assertEqual(stream.getvalue(),'')

    def test_service_error_discards_command_output(self):
        with patch.object(maintenance.subprocess,'run',return_value=subprocess.CompletedProcess([],1,'token','secret')):
            self.assertEqual(maintenance.run('diagnostic'),'')
