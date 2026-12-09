#!/usr/bin/env bash
# =============================================================================
# OpsVPN website + admin panel — one-step install / update
# (Ubuntu 22.04 / 24.04, run as root on the web server, not on a VPN node)
#
#   curl -fsSL https://raw.githubusercontent.com/rezamirmhrabi/opsvpn/main/server/opsvpn-web-deploy.sh | bash
#
# What it does:
#   1. Downloads (or updates) the OpsVPN code from GitHub into /root/opsvpn-src.
#   2. Installs the admin panel   → https://panel.opsvpn.live
#   3. Installs the landing page  → https://opsvpn.live (and www.opsvpn.live)
#      The landing domain also serves /api/app/* from the panel, which is what
#      the Android, Windows and browser apps call (sign-up, Google/Apple, delete).
#   4. Checks that everything answers.
#
# Before the first run, point these DNS A records at this server:
#   opsvpn.live, www.opsvpn.live, panel.opsvpn.live
#
# Safe to re-run at any time to update: panel data, admins and nodes are kept.
#
# Optional settings (put them before "bash", e.g. ... | DOMAIN=example.com bash):
#   DOMAIN        landing domain                 (default: opsvpn.live)
#   PANEL_DOMAIN  admin panel domain             (default: panel.$DOMAIN)
#   EMAIL         Let's Encrypt contact e-mail   (default: none)
#   WWW           1 = also serve www.$DOMAIN     (default: 1)
#   PANEL_PORT    local port of the panel        (default: 8080)
#   BRANCH        git branch to deploy           (default: main)
#   REPO_URL      git repository                 (default: the OpsVPN GitHub repo)
#   SRC_DIR       where the code is kept         (default: /root/opsvpn-src)
# =============================================================================
set -euo pipefail

[[ $EUID -eq 0 ]] || { echo "Run as root (sudo -i, then run the command again)"; exit 1; }

DOMAIN="${DOMAIN:-opsvpn.live}"
DOMAIN="${DOMAIN,,}"
PANEL_DOMAIN="${PANEL_DOMAIN:-panel.$DOMAIN}"
PANEL_DOMAIN="${PANEL_DOMAIN,,}"
EMAIL="${EMAIL:-}"
WWW="${WWW:-1}"
PANEL_PORT="${PANEL_PORT:-8080}"
BRANCH="${BRANCH:-main}"
REPO_URL="${REPO_URL:-https://github.com/rezamirmhrabi/opsvpn.git}"
SRC_DIR="${SRC_DIR:-/root/opsvpn-src}"

DOMAIN_RE='^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'
[[ "$DOMAIN" =~ $DOMAIN_RE ]] || { echo "Invalid DOMAIN: $DOMAIN"; exit 1; }
[[ "$PANEL_DOMAIN" =~ $DOMAIN_RE ]] || { echo "Invalid PANEL_DOMAIN: $PANEL_DOMAIN"; exit 1; }
[[ "$DOMAIN" != "$PANEL_DOMAIN" ]] || { echo "DOMAIN and PANEL_DOMAIN must be different"; exit 1; }
[[ "$PANEL_PORT" =~ ^[0-9]+$ ]] && (( PANEL_PORT > 0 && PANEL_PORT < 65536 )) || { echo "Invalid PANEL_PORT"; exit 1; }
[[ "$BRANCH" =~ ^[A-Za-z0-9._/-]+$ ]] || { echo "Invalid BRANCH"; exit 1; }
[[ "$WWW" == 0 || "$WWW" == 1 ]] || { echo "WWW must be 0 or 1"; exit 1; }

step() { echo; echo "================================================================"; echo "==> $*"; echo "================================================================"; }
warn() { echo "!! $*" >&2; }

# ------------------------------------------------------------------ 1. code
step "1/4  Getting the code ($BRANCH)"
export DEBIAN_FRONTEND=noninteractive
if ! command -v git >/dev/null 2>&1 || ! command -v dig >/dev/null 2>&1; then
  apt-get update -y
  apt-get install -y git curl ca-certificates dnsutils
fi

if [[ -d "$SRC_DIR/.git" ]]; then
  cd "$SRC_DIR"
  git remote set-url origin "$REPO_URL"
  git fetch --depth 50 origin "+refs/heads/$BRANCH:refs/remotes/origin/$BRANCH"
  STASHED=0
  # A half-finished merge from an earlier run cannot be stashed: drop it (its edits are in the stash list).
  if [[ -n "$(git ls-files -u)" ]]; then git reset --hard >/dev/null; fi
  # Keep your own edits (e.g. landing/src/config.ts: prices, links) across updates.
  if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
    git -c user.name=opsvpn -c user.email=opsvpn@localhost stash push -m "opsvpn-web-deploy $(date -u +%FT%TZ)" >/dev/null
    STASHED=1
  fi
  git checkout -B "$BRANCH" "origin/$BRANCH" >/dev/null 2>&1
  git reset --hard "origin/$BRANCH" >/dev/null
  if [[ $STASHED == 1 ]]; then
    if git -c user.name=opsvpn -c user.email=opsvpn@localhost stash pop >/dev/null 2>&1; then
      echo "    Your local edits were kept."
    else
      git reset --hard "origin/$BRANCH" >/dev/null
      warn "Your local edits conflict with the update; they are saved in 'git -C $SRC_DIR stash list'."
      warn "Continuing with the new code."
    fi
  fi
else
  if [[ -e "$SRC_DIR" ]]; then
    BACKUP="$SRC_DIR.old-$(date +%s)"
    warn "$SRC_DIR exists but is not a git checkout; moving it to $BACKUP"
    mv "$SRC_DIR" "$BACKUP"
  fi
  git clone --depth 50 --branch "$BRANCH" "$REPO_URL" "$SRC_DIR"
  cd "$SRC_DIR"
fi
echo "    Code: $(git log -1 --format='%h %s' | cut -c1-80)"
[[ -f panel/install.sh && -f landing/install.sh ]] || { echo "panel/ or landing/ is missing in $REPO_URL ($BRANCH)"; exit 1; }

# ------------------------------------------------------------------ DNS check
MY_IP="$(curl -4 -fsS --max-time 6 https://api.ipify.org 2>/dev/null || true)"
DNS_OK=1
for d in "$DOMAIN" "$PANEL_DOMAIN" $([[ "$WWW" == 1 ]] && echo "www.$DOMAIN"); do
  ips="$(dig +short A "$d" @1.1.1.1 2>/dev/null | grep -E '^[0-9.]+$' | tr '\n' ' ' || true)"
  if [[ -z "$ips" ]]; then
    warn "DNS: $d has no A record yet. Add one pointing to ${MY_IP:-this server}."
    DNS_OK=0
  elif [[ -n "$MY_IP" && " $ips " != *" $MY_IP "* ]]; then
    warn "DNS: $d points to $ips, but this server is $MY_IP."
    warn "     (If you use Cloudflare, set the record to 'DNS only' / grey cloud.)"
    DNS_OK=0
  else
    echo "    DNS: $d → $ips"
  fi
done
[[ $DNS_OK == 1 ]] || warn "HTTPS certificates are issued only once DNS is right; the script continues and Caddy keeps retrying."

# ------------------------------------------------------------------ 2. panel
step "2/4  Admin panel → https://$PANEL_DOMAIN"
DOMAIN="$PANEL_DOMAIN" EMAIL="$EMAIL" PANEL_PORT="$PANEL_PORT" WWW=0 bash "$SRC_DIR/panel/install.sh"

# ------------------------------------------------------------------ 3. landing
step "3/4  Landing page → https://$DOMAIN"
DOMAIN="$DOMAIN" EMAIL="$EMAIL" PANEL_PORT="$PANEL_PORT" WWW="$WWW" bash "$SRC_DIR/landing/install.sh"

# ------------------------------------------------------------------ 4. checks
step "4/4  Checking"
FAILED=0
check() { # name, command...
  local name="$1"; shift
  if "$@" >/dev/null 2>&1; then echo "    OK    $name"; else echo "    FAIL  $name"; FAILED=1; fi
}
https_ok() { # host, path — via this server, retrying while Caddy gets the certificate
  local i
  for i in $(seq 1 20); do
    curl -fsS --max-time 8 --resolve "$1:443:127.0.0.1" "https://$1$2" -o /dev/null && return 0
    sleep 3
  done
  return 1
}
check "panel service running"                 systemctl is-active --quiet opsvpn-panel
check "caddy running"                         systemctl is-active --quiet caddy
check "panel answers on 127.0.0.1:$PANEL_PORT" curl -fsS --max-time 5 "http://127.0.0.1:$PANEL_PORT/api/app/v1/config"
check "https://$DOMAIN"                        https_ok "$DOMAIN" /
check "https://$DOMAIN/api/app/v1/config (apps)" https_ok "$DOMAIN" /api/app/v1/config
check "https://$PANEL_DOMAIN"                  https_ok "$PANEL_DOMAIN" /

echo
if [[ $FAILED == 0 ]]; then
  echo "==> Done."
else
  echo "==> Installed, but some checks failed (see above)."
  [[ $DNS_OK == 1 ]] || echo "    Most likely DNS: fix the records above, wait a few minutes and run this script again."
  echo "    Logs: journalctl -u caddy -n 50   |   journalctl -u opsvpn-panel -n 50"
fi
cat <<EOF

    Website      https://$DOMAIN
    Admin panel  https://$PANEL_DOMAIN   (admin password: shown above on the first install;
                                          reset with: opsvpn-panel-admin <user>)

    In the panel, under Settings, set "Public URL" to https://$DOMAIN
    (Google and Apple sign-in in the apps need it).

    To update later, run the same command again.
EOF
exit "$FAILED"
