#!/usr/bin/env bash
# Build an independent image from the already-reviewed local R1 artifact.
set -euo pipefail
cd -- "$(dirname -- "$0")"
base=neopep-validator:parser-security-r1
target=neopep-validator:parser-security-r2
expected=sha256:4bc6069fb6fd7e38c10d5b32dcf89012dc64efb0d44aa718d8993520a44c2351
docker=(docker --context rootless)
test "$("${docker[@]}" info --format '{{json .SecurityOptions}}' | grep -c 'name=rootless')" = 1
test "$("${docker[@]}" image inspect "$base" --format '{{.Id}}')" = "$expected"
if "${docker[@]}" image inspect "$target" >/dev/null 2>&1; then
  printf '%s\n' 'R2 candidate already exists; refusing to replace it.' >&2
  exit 1
fi
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
installed=$("${docker[@]}" run --rm --pull=never --network=none --read-only --cap-drop=ALL \
  --security-opt=no-new-privileges --user=65532:65532 --memory=128m --memory-swap=128m --cpus=1 --pids-limit=16 \
  --log-driver=none --entrypoint /usr/bin/sha256sum "$expected" /opt/neo/validator.py)
test "${installed%% *}" = "$(sha256sum validator.py | cut -d' ' -f1)"
cp validator.py mp4-parser-security-r2.patch "$work/"
(cd "$work" && git apply --check mp4-parser-security-r2.patch && git apply mp4-parser-security-r2.patch)
printf 'FROM %s\nCOPY --chown=65532:65532 validator.py /opt/neo/validator.py\n' "$base" >"$work/Dockerfile"
test "$("${docker[@]}" image inspect "$base" --format '{{.Id}}')" = "$expected"
"${docker[@]}" build --pull=false --network=none --tag "$target" "$work"
"${docker[@]}" image inspect "$target" --format 'R2_IMAGE={{.Id}} USER={{.Config.User}}'
