#!/usr/bin/env bash
set -euo pipefail
unset DOCKER_HOST DOCKER_CONTEXT
docker=(docker --context rootless)
dir=integrations/campaign-mcp/validator-candidate
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
"${docker[@]}" build --secret id=apt_ca,src=/etc/ssl/certs/ca-certificates.crt -f "$dir/Dockerfile.jpeg-base" --iidfile "$tmp/base-id" "$dir"
# Resolve the tagged base to its immutable local ID before building the converter.
base=$(cat "$tmp/base-id")
"${docker[@]}" tag "$base" "neopep-jpeg-base:${base#sha256:}"
"${docker[@]}" build --build-arg "REVIEWED_IMAGE=neopep-jpeg-base:${base#sha256:}" \
    -f "$dir/Dockerfile.jpeg-converter" --iidfile "$tmp/image-id" .
image=$(cat "$tmp/image-id")
printf 'base=%s\nconverter=%s\n' "$base" "$image"
"${docker[@]}" image inspect "$image" --format 'User={{.Config.User}} Volumes={{json .Config.Volumes}}'
test "$("${docker[@]}" image inspect "$image" --format '{{len .Config.Volumes}}')" -eq 0
run=("${docker[@]}" run --rm --pull=never --network=none --read-only --cap-drop=ALL
    --security-opt=no-new-privileges --pids-limit=32 --memory=256m --memory-swap=256m
    --cpus=1 --user=65532:65532 --log-driver=none)
"${run[@]}" --entrypoint node "$image" -e '
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = (file) => fs.readFileSync(file, "utf8").trim();
for (const [file, expected] of Object.entries({
  "cpu.max": "100000 100000", "memory.max": "268435456", "memory.swap.max": "0", "pids.max": "32",
})) {
  const actual = read("/sys/fs/cgroup/" + file);
  console.log(file, actual);
  assert.equal(actual, expected);
}
assert.equal(process.getuid(), 65532);
assert.deepEqual(Object.keys(require("node:os").networkInterfaces()), ["lo"]);
assert.match(read("/proc/self/status"), /^CapEff:\s+0+$/m);
assert.match(read("/proc/self/status"), /^NoNewPrivs:\s+1$/m);
assert.throws(() => fs.writeFileSync("/tmp/neo-test", "test"), {code:"EROFS"});
'
for format in png webp; do
    "${run[@]}" --entrypoint /usr/bin/magick "$image" -size 320x160 gradient: -strip "$format:-" > "$tmp/input"
    time "${run[@]}" -e NEO_REQUIRE_CGROUP_LIMITS=1 -i "$image" "image/$format" < "$tmp/input" > "$tmp/output"
    test "$(wc -c < "$tmp/output")" -le 1048576
    test "$("${run[@]}" -i --entrypoint /usr/bin/magick "$image" identify -format '%m %wx%h' JPEG:- < "$tmp/output")" = 'JPEG 320x160'
    printf '%s output\n' "$format"
    sha256sum "$tmp/output"
    head -c 24 "$tmp/input" > "$tmp/corrupt"
    if "${run[@]}" -e NEO_REQUIRE_CGROUP_LIMITS=1 -i "$image" "image/$format" < "$tmp/corrupt" > "$tmp/rejected"; then
        echo "Truncated $format unexpectedly accepted" >&2
        exit 1
    fi
    test ! -s "$tmp/rejected"
done
