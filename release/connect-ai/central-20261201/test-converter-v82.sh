#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 3 ]]; then
  echo "Uso: $0 ARVORE_CONVERSOR ARVORE_GATEWAY TEMPORARIOS" >&2
  exit 2
fi

converter=$(realpath "$1")
gateway=$(realpath "$2")
scratch=$(realpath "$3")
[[ -f "$converter/test_conversion_gateway.py" && -f "$gateway/operational_gateway.py" ]]
[[ -d "$scratch" && -w "$scratch" ]]
run_dir=$(mktemp -d "$scratch/neopep-converter.XXXXXX")
trap 'rm -rf -- "$run_dir"' EXIT
export TMPDIR="$run_dir" MAGICK_TEMPORARY_PATH="$run_dir" PYTHONDONTWRITEBYTECODE=1
export PYTHONPATH="$gateway"
cd "$converter"
python3 -m unittest -v test_conversion_gateway
