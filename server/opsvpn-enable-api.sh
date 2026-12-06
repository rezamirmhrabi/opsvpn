#!/usr/bin/env bash
# =============================================================================
# OpsVPN — Enable Mobile / Desktop / Firefox Auto-Provisioning API on VPS
# Run on your existing Ubuntu 24.04 OpsVPN server (as root) after opsvpn-install.sh.
# Reads DB_PASS from /root/opsvpn/.secrets and exposes HTTPS API + Proxy on :9444
# using your existing Let's Encrypt TLS cert and opsvpn-user PostgreSQL table!
# =============================================================================
set -euo pipefail

[[ $EUID -eq 0 ]] || { echo "Run as root"; exit 1; }
[[ -f /root/opsvpn/.secrets ]] || { echo "Run opsvpn-install.sh first (/root/opsvpn/.secrets missing)"; exit 1; }
source /root/opsvpn/.secrets

DOMAIN="${DOMAIN:-opsvpn.tech}"
PROXY_PORT="${PROXY_PORT:-9444}"
AGENT_PORT="${AGENT_PORT:-9443}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
AGENT_SRC="$REPO_ROOT/node-agent"
AGENT_DEST="/opt/opsvpn-node-agent"

[[ -d "$AGENT_SRC" ]] || { echo "node-agent folder not found at $AGENT_SRC"; exit 1; }

if ! command -v node >/dev/null 2>&1; then
  echo "==> Installing Node.js 20 LTS"
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi

echo "==> Installing opsvpn-node-agent into $AGENT_DEST"
mkdir -p "$AGENT_DEST" /etc/opsvpn
cp -r "$AGENT_SRC/package.json" "$AGENT_SRC/tsconfig.json" "$AGENT_SRC/src" "$AGENT_DEST/"

cd "$AGENT_DEST"
npm install
npm run build

if [[ ! -f "$AGENT_DEST/.env" ]]; then
  AGENT_SECRET="$(openssl rand -hex 32)"
  cat > "$AGENT_DEST/.env" <<EOF
AGENT_PORT=$AGENT_PORT
AGENT_HOST=127.0.0.1
AGENT_SECRET=$AGENT_SECRET
DOMAIN=$DOMAIN
ENABLE_HTTPS_PROXY=1
PROXY_PORT=$PROXY_PORT
TLS_CERT_PATH=/etc/letsencrypt/live/$DOMAIN/fullchain.pem
TLS_KEY_PATH=/etc/letsencrypt/live/$DOMAIN/privkey.pem
SERVERS_JSON_PATH=/etc/opsvpn/servers.json
WG_INTERFACE=wg0
WG_CONF_PATH=/etc/wireguard/wg0.conf
WG_PUB_PATH=/etc/wireguard/server.pub
WG_PORT=51820
WG_PREFIX=10.40
DNS_IP=10.99.0.1
OVPN_CLIENTS_DIR=/root/opsvpn/clients
RADIUS_DATABASE_URL=postgresql://radius:$DB_PASS@127.0.0.1:5432/radius
EOF
  chmod 600 "$AGENT_DEST/.env"
fi

# Open port 9444 in nftables if not already present
if ! grep -q "$PROXY_PORT" /etc/nftables.conf; then
  sed -i "s/tcp dport { /tcp dport { $PROXY_PORT, /" /etc/nftables.conf
  nft -f /etc/nftables.conf
fi

cp "$AGENT_SRC/opsvpn-agent.service" /etc/systemd/system/opsvpn-agent.service
systemctl daemon-reload
systemctl enable --now opsvpn-agent.service
systemctl restart opsvpn-agent.service

echo ""
echo "==> Done! OpsVPN App API & Firefox Proxy is live on https://$DOMAIN:$PROXY_PORT/api/v1"
echo "==> Any user created via 'opsvpn-user add <user> <pass>' can now log in and auto-connect!"
systemctl status opsvpn-agent.service --no-pager -l | head -n 15
