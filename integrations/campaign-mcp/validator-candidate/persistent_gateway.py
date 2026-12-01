"""Candidate persistent gateway adapter; no live listener or release gate."""
import hashlib
import os
import re
import selectors
import subprocess
import time

from gateway import LIMITS, POLICY, make_handler
from persistent_runner import candidate_receipt


def bounded_run(args, *, input=None, stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL, timeout=12, check=False):
    """Linux host only. Bound stdout before accumulation and enforce deadline.
    The Docker CLI is terminated on failure; runner still removes its parser.
    """
    if check or stderr != subprocess.DEVNULL or stdout not in (subprocess.PIPE, subprocess.DEVNULL):
        raise ValueError('unsupported subprocess configuration')
    if stdout == subprocess.DEVNULL:
        return subprocess.run(args, input=input, stdout=stdout, stderr=stderr,
                              timeout=timeout, check=False)
    deadline=time.monotonic()+timeout
    data=memoryview(input or b'')
    received=bytearray()
    with subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL) as proc:
        try:
            with selectors.DefaultSelector() as sel:
                os.set_blocking(proc.stdout.fileno(),False)
                sel.register(proc.stdout,selectors.EVENT_READ)
                if data:
                    os.set_blocking(proc.stdin.fileno(),False)
                    sel.register(proc.stdin,selectors.EVENT_WRITE)
                else:
                    proc.stdin.close()
                while sel.get_map():
                    left=deadline-time.monotonic()
                    if left<=0:
                        raise subprocess.TimeoutExpired(args,timeout)
                    for key,event in sel.select(left):
                        stream=key.fileobj
                        if event==selectors.EVENT_READ:
                            try:
                                chunk=os.read(stream.fileno(),2049-len(received))
                            except BlockingIOError:
                                continue
                            if not chunk:
                                sel.unregister(stream)
                                stream.close()
                            else:
                                received.extend(chunk)
                                if len(received)>2048:
                                    raise ValueError('subprocess output exceeds 2048 bytes')
                        else:
                            try:
                                n=os.write(stream.fileno(),data[:65536])
                                data=data[n:]
                            except BlockingIOError:
                                continue
                            except BrokenPipeError:
                                data=data[len(data):]
                            if not data:
                                sel.unregister(stream)
                                stream.close()
            left=deadline-time.monotonic()
            if left<=0:
                raise subprocess.TimeoutExpired(args,timeout)
            code=proc.wait(timeout=left)
            return subprocess.CompletedProcess(args,code,bytes(received))
        except BaseException:
            if proc.poll() is None:
                proc.kill()
            proc.wait()
            raise


def make_persistent_handler(secret, image, scanner_id, runner=candidate_receipt):
    if not re.fullmatch(r'sha256:[a-f0-9]{64}',image):
        raise ValueError('parser image ID required')
    if not re.fullmatch(r'[a-f0-9]{64}',scanner_id):
        raise ValueError('scanner container ID required')

    def validate(parser, scanner, mime, data):
        try:
            receipt=runner(parser,scanner,mime,data,run=bounded_run)
            expected={'policy':POLICY,'mime':mime,'size':len(data),
                      'sha256':hashlib.sha256(data).hexdigest(),
                      'valid':True,'fullParse':True,'contentSafety':True}
            if (not isinstance(receipt,dict) or set(receipt)!=set(expected)
                    or any(type(receipt[k]) is not type(v) or receipt[k]!=v
                           for k,v in expected.items())):
                return None
            return expected
        except (OSError,ValueError,TypeError,TimeoutError,subprocess.SubprocessError):
            return None

    # Existing authenticated HTTP contract, now backed by the persistent runner.
    # No production main/flag is changed. Only local acceptance uses this factory.
    return make_handler(secret,image,scanner_id,runner=validate)
