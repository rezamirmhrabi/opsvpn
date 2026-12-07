#!/usr/bin/env bash
# =============================================================================
# OpsVPN Landing Page — installer (Ubuntu 22.04 / 24.04, run as root)
#
# Builds the static site and serves it with Caddy (automatic HTTPS):
#
#   git clone <repo> /root/opsvpn-src && cd /root/opsvpn-src
#   DOMAIN=opsvpn.com EMAIL=you@example.com bash landing/install.sh
#
# Works on its own server or next to the admin panel (each one is a separate
# Caddy site in /etc/caddy/sites/). Edit landing/src/config.ts (links, prices,
# locations) and re-run to update.
#
# Optional env:
#   DOMAIN   site domain (required)
#   EMAIL    Let's Encrypt contact e-mail
#   WWW=1    also serve www.$DOMAIN (redirects to $DOMAIN)
#   PANEL_PORT  local port of the admin panel (default: read from the
#               opsvpn-panel service). When the panel runs on this server,
#               https://$DOMAIN/api/app/* (the apps' sign-up API) is proxied to
#               it, so the panel itself can live on a subdomain such as
#               panel.$DOMAIN. Set PANEL_PORT=0 to disable.
# =============================================================================
set -euo pipefail

[[ $EUID -eq 0 ]] || { echo "Run as root"; exit 1; }
DOMAIN="${DOMAIN:-}"
DOMAIN="${DOMAIN,,}"
EMAIL="${EMAIL:-}"
WWW="${WWW:-0}"
[[ -n "$DOMAIN" ]] || { echo "Usage: DOMAIN=example.com bash landing/install.sh"; exit 1; }
[[ "$DOMAIN" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] || { echo "Invalid DOMAIN: $DOMAIN"; exit 1; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BUILD_DIR=/opt/opsvpn-landing-src
WEB_ROOT=/var/www/opsvpn-landing

echo "==> OpsVPN landing → https://$DOMAIN"

export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https rsync

if ! command -v node >/dev/null 2>&1 || [[ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]]; then
  echo "==> Installing Node.js 20 LTS (build only)"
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

echo "==> Building"
mkdir -p "$BUILD_DIR"
rsync -a --delete --exclude node_modules --exclude dist --exclude '*.sh' "$SCRIPT_DIR/" "$BUILD_DIR/"
cd "$BUILD_DIR"
if [[ -f package-lock.json ]]; then npm ci --no-audit --no-fund; else npm install --no-audit --no-fund; fi
npm run build

mkdir -p "$WEB_ROOT"
rsync -a --delete dist/ "$WEB_ROOT/"
chown -R root:root "$WEB_ROOT"
chmod -R a+rX "$WEB_ROOT"

# ------------------------------------------------------------ Caddy
mkdir -p /etc/caddy/sites
if [[ ! -f /etc/caddy/Caddyfile ]] || grep -qE '^:80\s*\{' /etc/caddy/Caddyfile; then
  {
    if [[ -n "$EMAIL" ]]; then echo "{"; echo "	email $EMAIL"; echo "}"; echo; fi
    echo "import /etc/caddy/sites/*.caddy"
  } > /etc/caddy/Caddyfile
elif ! grep -q 'import /etc/caddy/sites/\*.caddy' /etc/caddy/Caddyfile; then
  printf '\nimport /etc/caddy/sites/*.caddy\n' >> /etc/caddy/Caddyfile
fi

# Panel on this server? Then serve the apps' sign-up API under this domain too.
PANEL_PORT="${PANEL_PORT:-}"
if [[ -z "$PANEL_PORT" && -f /etc/systemd/system/opsvpn-panel.service ]]; then
  PANEL_PORT="$(sed -n 's/^Environment=PORT=//p' /etc/systemd/system/opsvpn-panel.service | tail -n1)"
fi
APP_API_BLOCK=""
if [[ -n "$PANEL_PORT" && "$PANEL_PORT" != 0 ]]; then
  APP_API_BLOCK="	# App sign-up API (admin panel on 127.0.0.1:$PANEL_PORT)
	handle /api/app/* {
		reverse_proxy 127.0.0.1:$PANEL_PORT
	}
"
  echo "==> /api/app/* → admin panel on 127.0.0.1:$PANEL_PORT"
fi

cat > /etc/caddy/sites/opsvpn-landing.caddy <<EOF
# Managed by landing/install.sh — re-running the installer overwrites this file.
$DOMAIN {
	encode zstd gzip
	header {
		Strict-Transport-Security "max-age=63072000; includeSubDomains"
		X-Content-Type-Options nosniff
		X-Frame-Options DENY
		Referrer-Policy strict-origin-when-cross-origin
		Permissions-Policy "camera=(), microphone=(), geolocation=()"
		Content-Security-Policy "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'"
		-Server
	}
$APP_API_BLOCK	handle {
		root * $WEB_ROOT
		@assets path /assets/*
		header @assets Cache-Control "public, max-age=31536000, immutable"
		try_files {path} /index.html
		file_server
	}
}
EOF
if [[ "$WWW" == 1 ]]; then
  cat >> /etc/caddy/sites/opsvpn-landing.caddy <<EOF

www.$DOMAIN {
	redir https://$DOMAIN{uri} permanent
}
EOF
fi

caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
systemctl enable caddy >/dev/null
systemctl reload caddy 2>/dev/null || systemctl restart caddy

if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
fi

echo ""
echo "==> Landing page is live: https://$DOMAIN"
echo "    Edit $SCRIPT_DIR/src/config.ts (links, prices, locations) and re-run this script to update."
