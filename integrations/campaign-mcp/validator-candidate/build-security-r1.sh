#!/usr/bin/env bash
# Build separate remediation candidates from the two audited local images.
# No changes to the host packages, existing image tags, containers or gates.
set -euo pipefail
test "$(docker context show)" = rootless
scanner=neopep-validator:clamd-1.4.7-audit
parser=neopep-validator:parser-audit
scanner_id=sha256:efc9b2afe5fa897d7ad229d3f2a03a9a8a9b74ae6d812ae7d6fc5aefc3f15af3
parser_id=sha256:c56494a9997bfff84dbc0c50e87ccdcbff1a6d0fc48593159539b69a45a5b97e
test "$(docker image inspect "$scanner" --format '{{.Id}}')" = "$scanner_id"
test "$(docker image inspect "$parser" --format '{{.Id}}')" = "$parser_id"
zstd='1.5.7+dfsg-1+deb13u1'
shadow='1:4.17.4-2+deb13u1'
build() {
  local base="$1" target="$2" id="$3"
  test "$(docker image inspect "$base" --format '{{.Id}}')" = "$id"
  if docker image inspect "$target" >/dev/null 2>&1; then
    echo "Candidate tag already exists; inspect before replacing: $target" >&2
    return 1
  fi
  docker build --pull=false --build-arg BASE_IMAGE="$base" \
    --build-arg ZSTD="$zstd" --build-arg SHADOW="$shadow" \
    -t "$target" - <<'DOCKERFILE'
ARG BASE_IMAGE
FROM ${BASE_IMAGE}
USER 0:0
ARG ZSTD
ARG SHADOW
RUN apt-get update \
 && apt-get install -y --no-install-recommends --only-upgrade \
      "libzstd1=$ZSTD" "passwd=$SHADOW" "login.defs=$SHADOW" \
 && test "$(dpkg-query -W -f='${Version}' libzstd1)" = "$ZSTD" \
 && test "$(dpkg-query -W -f='${Version}' passwd)" = "$SHADOW" \
 && test "$(dpkg-query -W -f='${Version}' login.defs)" = "$SHADOW" \
 && rm -rf /var/lib/apt/lists/*
USER 65532:65532
DOCKERFILE
  docker image inspect "$target" --format 'CANDIDATE_IMAGE={{.Id}} USER={{.Config.User}} ENTRYPOINT={{json .Config.Entrypoint}}'
  docker run --rm --pull=never --network=none --read-only \
    --cap-drop=ALL --security-opt=no-new-privileges \
    --user=65532:65532 --memory=256m --memory-swap=256m --cpus=1 \
    --pids-limit=64 --log-driver=none --entrypoint /usr/bin/dpkg-query \
    "$target" -W libzstd1 passwd login.defs
}
build "$scanner" neopep-validator:clamd-1.4.7-security-r1 "$scanner_id"
build "$parser" neopep-validator:parser-security-r1 "$parser_id"
echo 'TARGETED_PATCH_BUILD_OK (runtime and remaining security review pending)'
