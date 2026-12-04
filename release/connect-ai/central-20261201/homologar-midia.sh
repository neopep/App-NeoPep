#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
sha256sum -c release/connect-ai/central-20261201/INTEGRACAO-MIDIA.sha256
NEO_REAL_MEDIA_FIXTURES=1 npm --prefix integrations/campaign-mcp test
node tests/media-editor-v82-browser.cjs
if [[ $# == 3 ]]; then
  bash release/connect-ai/central-20261201/test-converter-v82.sh "$@"
elif [[ $# == 0 ]]; then
  echo 'Conversor não executado: informe árvore do conversor, gateway e temporários.'
else
  exit 2
fi
