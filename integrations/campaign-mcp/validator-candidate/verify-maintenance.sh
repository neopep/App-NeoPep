#!/usr/bin/env bash
# One local verification entry point. No deploy, install, or service changes.
set -u
cd -- "$(dirname -- "$0")"
export PYTHONDONTWRITEBYTECODE=1
result=0
python3 -m unittest discover -v || result=1
python3 maintenance.py status || result=1
python3 residual_audit.py || result=1
exit "$result"
