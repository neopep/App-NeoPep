#!/usr/bin/env bash
# Local Wrangler with remote VPC binding; no deploy, no interactive browser shortcuts.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.local/node/node-v24.23.0-linux-x64/bin:$PATH"
export CI=true
# Refuse to attach to an unrelated or stale listener.
if ss -H -ltn 'sport = :8789' | grep -q .; then
  echo 'Port 8789 already in use; no probe started.' >&2
  exit 1
fi
npx --yes wrangler@4.170.0 --version
timeout -k 10s 300s npx --yes wrangler@4.170.0 dev \
  --config vpc-probe/wrangler.jsonc --ip 127.0.0.1 --port 8789 \
  --show-interactive-dev-session=false </dev/null &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true' EXIT
echo 'Verificando disponibilidade...'
for i in $(seq 1 60); do
  if [ "$(curl -s --max-time 2 -o /dev/null -w '%{http_code}' http://127.0.0.1:8789/probe)" = 403 ]; then
    python3 vpc-probe/check.py
    exit
  fi
  kill -0 "$pid" 2>/dev/null || break
  sleep 2
done
echo 'WRANGLER_NOT_READY' >&2
exit 1
