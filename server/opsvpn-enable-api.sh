#!/usr/bin/env bash
# =============================================================================
# OpsVPN — Enable Mobile / Desktop / Firefox Auto-Provisioning API on VPS
# Run on your existing Ubuntu 24.04 OpsVPN server (as root) after opsvpn-install.sh.
# Reads DB_PASS from /root/opsvpn/.secrets and exposes HTTPS API + Proxy on :9444
# using your existing Let's Encrypt TLS cert and opsvpn-user PostgreSQL table.
#
# Safe to re-run: it updates the agent code and its config, and keeps the
# existing AGENT_SECRET.
#   DOMAIN=vpn.example.com bash opsvpn-enable-api.sh
#   NODE_NAME="Netherlands - Amsterdam" NODE_COUNTRY=NL NODE_CITY=Amsterdam NODE_ID=nl1 bash opsvpn-enable-api.sh
# =============================================================================
set -euo pipefail

[[ $EUID -eq 0 ]] || { echo "Run as root"; exit 1; }
BASE=/root/opsvpn
[[ -f $BASE/.secrets ]] || { echo "Run opsvpn-install.sh first ($BASE/.secrets missing)"; exit 1; }
# shellcheck disable=SC1091
source "$BASE/.secrets"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
AGENT_SRC="$REPO_ROOT/node-agent"
AGENT_DEST="/opt/opsvpn-node-agent"
ENV_FILE="$AGENT_DEST/.env"

[[ -d "$AGENT_SRC" ]] || { echo "node-agent folder not found at $AGENT_SRC"; exit 1; }

# Read one KEY=value from the existing agent .env (no sourcing: values may contain spaces).
old_env() { [[ -f $ENV_FILE ]] && sed -n "s/^$1=//p" "$ENV_FILE" | tail -n1 || true; }

# ---------------------------- domain detection -------------------------------
# Order: DOMAIN env > node.env written by opsvpn-install.sh > existing agent .env
#        > the only Let's Encrypt certificate on this server.
if [[ -z "${DOMAIN:-}" && -f $BASE/node.env ]]; then
  DOMAIN="$(sed -n 's/^DOMAIN=//p' "$BASE/node.env" | tail -n1)"
fi
[[ -z "${DOMAIN:-}" ]] && DOMAIN="$(old_env DOMAIN)"
if [[ -z "${DOMAIN:-}" ]]; then
  mapfile -t LIVE < <(find /etc/letsencrypt/live -mindepth 1 -maxdepth 1 -type d ! -name README -printf '%f\n' 2>/dev/null)
  [[ ${#LIVE[@]} -eq 1 ]] && DOMAIN="${LIVE[0]}"
fi
[[ -n "${DOMAIN:-}" ]] || { echo "Cannot detect the node domain. Run again with DOMAIN=your.domain"; exit 1; }
[[ -f /etc/letsencrypt/live/$DOMAIN/fullchain.pem ]] || {
  echo "No Let's Encrypt certificate for '$DOMAIN' in /etc/letsencrypt/live. Wrong DOMAIN?"; exit 1; }

PROXY_PORT="${PROXY_PORT:-$(old_env PROXY_PORT)}";                 PROXY_PORT="${PROXY_PORT:-9444}"
AGENT_PORT="${AGENT_PORT:-$(old_env AGENT_PORT)}";                 AGENT_PORT="${AGENT_PORT:-9443}"
PROXY_ALLOWED_PORTS="${PROXY_ALLOWED_PORTS:-$(old_env PROXY_ALLOWED_PORTS)}"; PROXY_ALLOWED_PORTS="${PROXY_ALLOWED_PORTS:-80,443,8080,8443}"
NODE_ID="${NODE_ID:-$(old_env NODE_ID)}";                          NODE_ID="${NODE_ID:-de1}"
NODE_NAME="${NODE_NAME:-$(old_env NODE_NAME)}";                    NODE_NAME="${NODE_NAME:-Germany - Frankfurt}"
NODE_COUNTRY="${NODE_COUNTRY:-$(old_env NODE_COUNTRY)}";           NODE_COUNTRY="${NODE_COUNTRY:-DE}"
NODE_CITY="${NODE_CITY:-$(old_env NODE_CITY)}";                    NODE_CITY="${NODE_CITY:-Frankfurt}"
WG_PRUNE_LEGACY_ORPHANS="${WG_PRUNE_LEGACY_ORPHANS:-$(old_env WG_PRUNE_LEGACY_ORPHANS)}"; WG_PRUNE_LEGACY_ORPHANS="${WG_PRUNE_LEGACY_ORPHANS:-0}"
AGENT_SECRET="$(old_env AGENT_SECRET)"
[[ ${#AGENT_SECRET} -ge 16 ]] || AGENT_SECRET="$(openssl rand -hex 32)"
# Token the admin panel (panel/) uses to manage this node. Kept across re-runs;
# rotate with: ROTATE_PANEL_TOKEN=1 bash opsvpn-enable-api.sh
PANEL_TOKEN="$(old_env PANEL_TOKEN)"
if [[ ${#PANEL_TOKEN} -lt 32 || "${ROTATE_PANEL_TOKEN:-0}" == 1 ]]; then PANEL_TOKEN="$(openssl rand -hex 32)"; fi
# Optional: only accept panel requests from these IPs (comma separated), e.g. the panel server.
PANEL_ALLOWED_IPS="${PANEL_ALLOWED_IPS-$(old_env PANEL_ALLOWED_IPS)}"

echo "==> Node domain: $DOMAIN"

# ------------------------------- Node.js -------------------------------------
if ! command -v node >/dev/null 2>&1 || [[ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]]; then
  echo "==> Installing Node.js 20 LTS"
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi

# ------------------------------- agent code ----------------------------------
echo "==> Installing opsvpn-node-agent into $AGENT_DEST"
mkdir -p "$AGENT_DEST" /etc/opsvpn
rm -rf "$AGENT_DEST/src" "$AGENT_DEST/dist"
cp -r "$AGENT_SRC/package.json" "$AGENT_SRC/tsconfig.json" "$AGENT_SRC/src" "$AGENT_DEST/"
[[ -f "$AGENT_SRC/package-lock.json" ]] && cp "$AGENT_SRC/package-lock.json" "$AGENT_DEST/"

cd "$AGENT_DEST"
if [[ -f package-lock.json ]]; then npm ci --no-audit --no-fund; else npm install --no-audit --no-fund; fi
npm run build

# --------------------------------- config ------------------------------------
umask 077
cat > "$ENV_FILE.new" <<EOF
AGENT_PORT=$AGENT_PORT
AGENT_HOST=127.0.0.1
AGENT_SECRET=$AGENT_SECRET
DOMAIN=$DOMAIN
ENABLE_HTTPS_PROXY=1
PROXY_PORT=$PROXY_PORT
PROXY_ALLOWED_PORTS=$PROXY_ALLOWED_PORTS
TLS_CERT_PATH=/etc/letsencrypt/live/$DOMAIN/fullchain.pem
TLS_KEY_PATH=/etc/letsencrypt/live/$DOMAIN/privkey.pem
SERVERS_JSON_PATH=/etc/opsvpn/servers.json
NODE_ID=$NODE_ID
NODE_NAME=$NODE_NAME
NODE_COUNTRY=$NODE_COUNTRY
NODE_CITY=$NODE_CITY
WG_INTERFACE=wg0
WG_CONF_PATH=/etc/wireguard/wg0.conf
WG_PUB_PATH=/etc/wireguard/server.pub
WG_PORT=51820
WG_PREFIX=10.40
WG_RECONCILE_SEC=60
WG_PRUNE_LEGACY_ORPHANS=$WG_PRUNE_LEGACY_ORPHANS
DNS_IP=10.99.0.1
OVPN_CLIENTS_DIR=$BASE/clients
RADIUS_DATABASE_URL=postgresql://radius:$DB_PASS@127.0.0.1:5432/radius
PANEL_TOKEN=$PANEL_TOKEN
PANEL_ALLOWED_IPS=$PANEL_ALLOWED_IPS
EOF
chmod 600 "$ENV_FILE.new"
mv "$ENV_FILE.new" "$ENV_FILE"
umask 022

# ------------------------------- firewall ------------------------------------
if ! grep -qE "tcp dport \{[^}]*\b$PROXY_PORT\b" /etc/nftables.conf; then
  sed -i "s/tcp dport { /tcp dport { $PROXY_PORT, /" /etc/nftables.conf
  nft -f /etc/nftables.conf
fi

# ---------------------- certificate renewal hook -----------------------------
HOOK=/etc/letsencrypt/renewal-hooks/deploy/opsvpn.sh
if [[ -f $HOOK ]] && ! grep -q opsvpn-agent "$HOOK"; then
  echo "systemctl restart opsvpn-agent 2>/dev/null || true" >> "$HOOK"
fi

# -------------------------------- service ------------------------------------
cp "$AGENT_SRC/opsvpn-agent.service" /etc/systemd/system/opsvpn-agent.service
systemctl daemon-reload
systemctl enable opsvpn-agent.service
systemctl restart opsvpn-agent.service
sleep 2

echo ""
if systemctl is-active --quiet opsvpn-agent.service; then
  echo "==> Done! OpsVPN App API & Firefox Proxy is live on https://$DOMAIN:$PROXY_PORT/api/v1"
  echo "==> Any user created via 'opsvpn-user add <user> <pass>' can now log in."
  echo ""
  echo "==> Admin panel connection for this node (Servers > Add server in the panel):"
  echo "      URL   : https://$DOMAIN:$PROXY_PORT"
  echo "      Token : $PANEL_TOKEN"
  [[ -n "$PANEL_ALLOWED_IPS" ]] && echo "      Allowed panel IPs: $PANEL_ALLOWED_IPS"
else
  echo "!! opsvpn-agent failed to start. Logs: journalctl -u opsvpn-agent -n 50"
fi
systemctl status opsvpn-agent.service --no-pager -l | head -n 15 || true
