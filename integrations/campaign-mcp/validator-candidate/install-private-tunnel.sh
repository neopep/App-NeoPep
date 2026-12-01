#!/usr/bin/env bash
# Dedicated user service for the existing TEST tunnel. No public routes,
# token rotation, changes to other connectors, Worker deployment or upload gates.
set -euo pipefail
test "$(id -u)" != 0
token="$HOME/.config/neopep-validator/cloudflared.token"
test -f "$token" && test ! -L "$token" && test -O "$token" && test -s "$token"
chmod 600 "$token"
bin="$(command -v cloudflared)"
test "$bin" = /usr/bin/cloudflared
unit=neopep-validator-tunnel-candidate.service
dir="$HOME/.config/systemd/user"
mkdir -p "$dir"
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
cat > "$tmp" <<'UNIT'
[Unit]
Description=NeoPep private TEST tunnel candidate
Wants=neopep-validator-gateway-candidate.service
After=neopep-validator-gateway-candidate.service
[Service]
Type=simple
ExecStart=/usr/bin/cloudflared tunnel --protocol quic run --token-file %h/.config/neopep-validator/cloudflared.token
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
UMask=0077
TimeoutStopSec=30
[Install]
WantedBy=default.target
UNIT
if [[ -e "$dir/$unit" || -L "$dir/$unit" ]]; then
  test ! -L "$dir/$unit"
  cmp -s "$tmp" "$dir/$unit" || { echo "Existing unit differs; refusing overwrite"; exit 1; }
else
  install -m 600 "$tmp" "$dir/$unit"
fi
systemctl --user daemon-reload
systemctl --user enable --now "$unit"
for i in $(seq 1 30); do
  if systemctl --user is-active --quiet "$unit"; then
    invocation="$(systemctl --user show "$unit" -p InvocationID --value)"
    count="$(journalctl --user -u "$unit" "_SYSTEMD_INVOCATION_ID=$invocation" --no-pager -o cat 2>/dev/null | grep -c 'Registered tunnel connection.*protocol=quic' || true)"
    if [[ "$count" =~ ^[0-9]+$ ]] && (( count >= 1 )); then
      systemctl --user is-enabled "$unit"
      echo "QUIC_REGISTRATIONS=$count (current service invocation)"
      echo 'PRIVATE_TUNNEL_SERVICE_OK (VPC health probe and Windows startup still pending)'
      exit 0
    fi
  fi
  sleep 2
done
echo 'Service configured; QUIC registration not yet confirmed in journal. Check Cloudflare and local logs.'
exit 1
