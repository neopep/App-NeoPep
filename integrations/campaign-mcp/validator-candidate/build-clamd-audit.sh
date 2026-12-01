#!/usr/bin/env bash
# Candidate only: build a new scanner image; never replace or stop the old scanner.
# Run on the already homologated rootless Docker context in Ubuntu/WSL.
set -euo pipefail
test "$(docker context show)" = rootless
tag=clamav/clamav-debian:1.4.7_base
base="$(docker image inspect "$tag" --format '{{range .RepoDigests}}{{println .}}{{end}}' | grep -E '^(docker\.io/)?clamav/clamav-debian@sha256:5ade4e49[0-9a-f]{56}$')"
# Require exactly one matching complete digest from the existing local image.
printf '%s\n' "$base" | grep -Eq '^(docker\.io/)?clamav/clamav-debian@sha256:5ade4e49[0-9a-f]{56}$'
test "$(printf '%s\n' "$base" | wc -l)" -eq 1
test "$(docker image inspect "$base" --format '{{.Id}}')" = "$(docker image inspect "$tag" --format '{{.Id}}')"
printf 'BASE_DIGEST=%s\n' "$base"
# No repository files, credentials or signature database are sent as build context.
# APT package versions remain candidate until the actual inventory is audited and pinned.
docker build --pull=false --build-arg BASE_IMAGE="$base" -t neopep-validator:clamd-1.4.7-audit - <<'DOCKERFILE'
ARG BASE_IMAGE
FROM ${BASE_IMAGE}
USER 0:0
RUN apt-get update && apt-get install -y --no-install-recommends python3 && rm -rf /var/lib/apt/lists/* \
    && /usr/bin/python3 -c 'import socket, struct, sys, json'
ENV TZ=UTC
USER 65532:65532
HEALTHCHECK NONE
ENTRYPOINT ["/usr/sbin/clamd","--config-file=/etc/neo-clamd.conf"]
DOCKERFILE
image="$(docker image inspect neopep-validator:clamd-1.4.7-audit --format '{{.Id}}')"
printf 'CANDIDATE_IMAGE_ID=%s\n' "$image"
docker image inspect "$image" --format 'User={{.Config.User}} Volumes={{json .Config.Volumes}}'
# Inspect new dependencies without exposing the host database or user files.
docker run --rm --pull=never --network=none --read-only --cap-drop=ALL \
  --security-opt=no-new-privileges --user=65532:65532 --memory=256m \
  --memory-swap=256m --cpus=1 --pids-limit=64 --log-driver=none \
  --entrypoint /bin/sh "$image" -ec 'clamscan --version; /usr/bin/python3 --version; /usr/bin/python3 -c "import socket, struct, json"; dpkg-query -W python3 python3-minimal libpython3-stdlib'
printf 'CLAMD_CANDIDATE_BUILD_OK (not runtime homologation)\n'
