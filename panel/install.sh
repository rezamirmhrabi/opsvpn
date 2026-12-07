#!/usr/bin/env bash
# =============================================================================
# OpsVPN Admin Panel — installer (Ubuntu 22.04 / 24.04, run as root)
#
# Installs the panel on its OWN server (not the VPN node), behind Caddy with an
# automatic Let's Encrypt certificate:
#
#   git clone <repo> /root/opsvpn-src && cd /root/opsvpn-src
#   DOMAIN=opsvpn.live EMAIL=you@example.com bash panel/install.sh
#
# Point the domain's DNS A record (and AAAA if any) at this server first.
# Safe to re-run: it updates the code and keeps data, admins and nodes.
#
# Optional env:
#   DOMAIN       panel domain                       (default: opsvpn.live)
#   EMAIL        Let's Encrypt contact e-mail       (default: none)
#   ADMIN_USER   first admin user name              (default: admin)
#   PANEL_PORT   local port the app listens on      (default: 8080)
#   WWW=1        also serve www.$DOMAIN (redirects to $DOMAIN)
# =============================================================================
set -euo pipefail

[[ $EUID -eq 0 ]] || { echo "Run as root"; exit 1; }

DOMAIN="${DOMAIN:-opsvpn.live}"
DOMAIN="${DOMAIN,,}"
EMAIL="${EMAIL:-}"
ADMIN_USER="${ADMIN_USER:-admin}"
PANEL_PORT="${PANEL_PORT:-8080}"
WWW="${WWW:-0}"

[[ "$DOMAIN" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] || { echo "Invalid DOMAIN: $DOMAIN"; exit 1; }
[[ "$PANEL_PORT" =~ ^[0-9]+$ ]] || { echo "Invalid PANEL_PORT"; exit 1; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR=/opt/opsvpn-panel
DATA_DIR=/var/lib/opsvpn-panel
SVC_USER=opsvpn-panel

echo "==> OpsVPN panel → https://$DOMAIN"

# ------------------------------------------------------------ packages
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https rsync

if ! command -v node >/dev/null 2>&1 || [[ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]]; then
  echo "==> Installing Node.js 20 LTS"
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi

if ! command -v caddy >/dev/null 2>&1; then
  echo "==> Installing Caddy"
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

# ------------------------------------------------------------ app code
id -u "$SVC_USER" >/dev/null 2>&1 || useradd --system --home "$DATA_DIR" --shell /usr/sbin/nologin "$SVC_USER"
install -d -m 700 -o "$SVC_USER" -g "$SVC_USER" "$DATA_DIR"
mkdir -p "$APP_DIR"

echo "==> Building panel in $APP_DIR"
rsync -a --delete --exclude node_modules --exclude dist --exclude '*.sh' "$SCRIPT_DIR/" "$APP_DIR/"
cd "$APP_DIR"
if [[ -f package-lock.json ]]; then npm ci --no-audit --no-fund; else npm install --no-audit --no-fund; fi
npm run build
npm prune --omit=dev --no-audit --no-fund
chown -R root:root "$APP_DIR"

# ------------------------------------------------------------ service
cat > /etc/systemd/system/opsvpn-panel.service <<EOF
[Unit]
Description=OpsVPN Admin Panel
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$SVC_USER
Group=$SVC_USER
WorkingDirectory=$APP_DIR
Environment=NODE_ENV=production
Environment=PORT=$PANEL_PORT
Environment=HOST=127.0.0.1
Environment=DATA_DIR=$DATA_DIR
Environment=COOKIE_SECURE=1
Environment=TRUST_PROXY=1
ExecStart=/usr/bin/node $APP_DIR/dist/server/main.js
Restart=always
RestartSec=3

NoNewPrivileges=true
PrivateTmp=true
PrivateDevices=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$DATA_DIR
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictSUIDSGID=true
RestrictNamespaces=true
LockPersonality=true
CapabilityBoundingSet=
AmbientCapabilities=
UMask=0077

[Install]
WantedBy=multi-user.target
EOF

# Helper to reset/create admins (the running service keeps data in memory,
# so it is stopped while the data file is changed).
cat > /usr/local/bin/opsvpn-panel-admin <<EOF
#!/usr/bin/env bash
# Usage: opsvpn-panel-admin [username] [password]
# Creates the admin, or resets its password and disables its 2FA.
set -euo pipefail
systemctl stop opsvpn-panel
trap 'systemctl start opsvpn-panel' EXIT
runuser -u $SVC_USER -- env DATA_DIR=$DATA_DIR /usr/bin/node $APP_DIR/dist/server/main.js create-admin "\$@"
EOF
chmod 755 /usr/local/bin/opsvpn-panel-admin

systemctl daemon-reload
systemctl enable opsvpn-panel >/dev/null

FIRST_PASSWORD=""
if [[ ! -s $DATA_DIR/data.json ]] || ! grep -q '"passwordHash"' "$DATA_DIR/data.json"; then
  systemctl stop opsvpn-panel 2>/dev/null || true
  OUT="$(runuser -u "$SVC_USER" -- env DATA_DIR="$DATA_DIR" /usr/bin/node "$APP_DIR/dist/server/main.js" create-admin "$ADMIN_USER")"
  FIRST_PASSWORD="$(sed -n 's/^Password: //p' <<<"$OUT")"
fi
systemctl restart opsvpn-panel

# ------------------------------------------------------------ Caddy
# Every OpsVPN site lives in /etc/caddy/sites/*.caddy so the panel and the
# landing page can share one server.
mkdir -p /etc/caddy/sites
if [[ ! -f /etc/caddy/Caddyfile ]] || grep -qE '^:80\s*\{' /etc/caddy/Caddyfile; then
  # stock Caddyfile → replace it
  {
    if [[ -n "$EMAIL" ]]; then echo "{"; echo "	email $EMAIL"; echo "}"; echo; fi
    echo "import /etc/caddy/sites/*.caddy"
  } > /etc/caddy/Caddyfile
elif ! grep -q 'import /etc/caddy/sites/\*.caddy' /etc/caddy/Caddyfile; then
  printf '\nimport /etc/caddy/sites/*.caddy\n' >> /etc/caddy/Caddyfile
fi

cat > /etc/caddy/sites/opsvpn-panel.caddy <<EOF
# Managed by panel/install.sh — re-running the installer overwrites this file.
$DOMAIN {
	encode zstd gzip
	header {
		Strict-Transport-Security "max-age=63072000; includeSubDomains"
		X-Content-Type-Options nosniff
		X-Frame-Options DENY
		Referrer-Policy no-referrer
		Permissions-Policy "camera=(), microphone=(), geolocation=()"
		X-Robots-Tag "noindex, nofollow"
		-Server
	}
	reverse_proxy 127.0.0.1:$PANEL_PORT
}
EOF
if [[ "$WWW" == 1 ]]; then
  cat >> /etc/caddy/sites/opsvpn-panel.caddy <<EOF

www.$DOMAIN {
	redir https://$DOMAIN{uri} permanent
}
EOF
fi

caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
systemctl enable caddy >/dev/null
systemctl reload caddy 2>/dev/null || systemctl restart caddy

# ------------------------------------------------------------ firewall
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
fi

sleep 2
echo ""
if systemctl is-active --quiet opsvpn-panel; then
  echo "==> Panel is running: https://$DOMAIN"
  if [[ -n "$FIRST_PASSWORD" ]]; then
    echo ""
    echo "    Admin user : $ADMIN_USER"
    echo "    Password   : $FIRST_PASSWORD"
    echo "    (shown once — log in, change it and enable 2FA in Settings)"
  fi
  echo ""
  echo "==> Next: on every VPN node run  bash server/opsvpn-enable-api.sh"
  echo "    and add the URL + Token it prints under Servers → Add server."
  echo "    Tip: set PANEL_ALLOWED_IPS=$(curl -4 -fsS --max-time 5 https://api.ipify.org 2>/dev/null || echo '<this server IP>') on the nodes."
  echo ""
  echo "    Reset an admin password:  opsvpn-panel-admin <user> [new-password]"
else
  echo "!! opsvpn-panel failed to start. Logs: journalctl -u opsvpn-panel -n 50"
  exit 1
fi
