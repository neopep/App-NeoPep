#!/usr/bin/env python3
"""One-shot PDF structural inspection worker. No network, credentials or persistence.
Input: raw PDF bytes on stdin. Output: bounded JSON metadata on stdout.
This worker is not an HTTP endpoint and is not an antivirus.
"""
import json
import sys
from pathlib import Path
import importlib.util

spec = importlib.util.spec_from_file_location("preflight", Path(__file__).with_name("pdf-preflight-candidate.py"))
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

def main():
    try:
        data = sys.stdin.buffer.read(mod.MAX_INPUT + 1)
        result = mod.preflight(data)
        print(json.dumps({"ok": True, **result}, separators=(",", ":")), flush=True)
        return 0
    except (mod.Rejected, OSError, ValueError, MemoryError, RecursionError):
        print('{"ok":false,"error":"pdf_rejected"}', flush=True)
        return 2

if __name__ == "__main__":
    sys.exit(main())
