#!/usr/bin/env bash
# =============================================================================
# OpsVPN — update the node agent on a VPN server (one step, with automatic rollback)
# Run as root on each VPN node (not on the website/panel server):
#
#   curl -fsSL https://raw.githubusercontent.com/rezamirmhrabi/opsvpn/main/server/opsvpn-node-update.sh | bash
#
# What it does:
#   1. Downloads (or updates) the OpsVPN code from GitHub into /root/opsvpn-src.
#   2. Backs up the running agent (/opt/opsvpn-node-agent).
#   3. Installs the new agent with server/opsvpn-enable-api.sh, which keeps this
#      node's settings: domain, name, country, AGENT_SECRET and the panel token.
#      Users, devices and VPN configs are not touched.
#   4. Checks that the new agent is running; if not, puts the backup back.
#
# Safe to re-run. The panel does not need any change: same URL, same token.
#
# Optional settings (put them before "bash", e.g. ... | BRANCH=dev bash):
#   BRANCH    git branch          (default: main)
#   REPO_URL  git repository      (default: the OpsVPN GitHub repo)
#   SRC_DIR   where code is kept  (default: /root/opsvpn-src)
# =============================================================================
set -euo pipefail

[[ $EUID -eq 0 ]] || { echo "Run as root (sudo -i, then run the command again)"; exit 1; }

BRANCH="${BRANCH:-main}"
REPO_URL="${REPO_URL:-https://github.com/rezamirmhrabi/opsvpn.git}"
SRC_DIR="${SRC_DIR:-/root/opsvpn-src}"
AGENT_DIR=/opt/opsvpn-node-agent
ENV_FILE="$AGENT_DIR/.env"
[[ "$BRANCH" =~ ^[A-Za-z0-9._/-]+$ ]] || { echo "Invalid BRANCH"; exit 1; }

step() { echo; echo "================================================================"; echo "==> $*"; echo "================================================================"; }
warn() { echo "!! $*" >&2; }

# ------------------------------------------------------------ 0. checks
[[ -f /root/opsvpn/.secrets ]] || { echo "This is not an OpsVPN node (/root/opsvpn/.secrets missing). Run server/opsvpn-install.sh first."; exit 1; }
if [[ ! -f "$ENV_FILE" ]]; then
  echo "The node agent is not installed yet. Install it once with:"
  echo "  bash $SRC_DIR/server/opsvpn-enable-api.sh   (after cloning the code)"
  echo "This script then keeps it up to date."
  exit 1
fi
env_val() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -n1; }
OLD_VERSION="unknown"
health() {
  curl -fsS --max-time 4 -H "x-opsvpn-agent-secret: $(env_val AGENT_SECRET)" \
    "http://127.0.0.1:$(env_val AGENT_PORT)/agent/v1/health" 2>/dev/null || true
}
version_of() { sed -n 's/.*"version":"\([^"]*\)".*/\1/p'; }
OLD_VERSION="$(health | version_of)"; OLD_VERSION="${OLD_VERSION:-not running}"
echo "Current agent: $OLD_VERSION"

# ------------------------------------------------------------ 1. code
step "1/4  Getting the code ($BRANCH)"
export DEBIAN_FRONTEND=noninteractive
command -v git >/dev/null 2>&1 || { apt-get update -y; apt-get install -y git curl ca-certificates; }
if [[ -d "$SRC_DIR/.git" ]]; then
  cd "$SRC_DIR"
  git remote set-url origin "$REPO_URL"
  git fetch --depth 50 origin "+refs/heads/$BRANCH:refs/remotes/origin/$BRANCH"
  if [[ -n "$(git ls-files -u)" ]]; then git reset --hard >/dev/null; fi
  if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
    git -c user.name=opsvpn -c user.email=opsvpn@localhost stash push -m "opsvpn-node-update $(date -u +%FT%TZ)" >/dev/null
    warn "Local edits in $SRC_DIR were saved with 'git stash' (see: git -C $SRC_DIR stash list)."
  fi
  git checkout -B "$BRANCH" "origin/$BRANCH" >/dev/null 2>&1
  git reset --hard "origin/$BRANCH" >/dev/null
else
  if [[ -e "$SRC_DIR" ]]; then
    warn "$SRC_DIR exists but is not a git checkout; moving it to $SRC_DIR.old-$(date +%s)"
    mv "$SRC_DIR" "$SRC_DIR.old-$(date +%s)"
  fi
  git clone --depth 50 --branch "$BRANCH" "$REPO_URL" "$SRC_DIR"
  cd "$SRC_DIR"
fi
echo "    Code: $(git log -1 --format='%h %s' | cut -c1-80)"
[[ -f server/opsvpn-enable-api.sh && -d node-agent/src ]] || { echo "node-agent is missing in $REPO_URL ($BRANCH)"; exit 1; }
NEW_VERSION="$(sed -n "s/^export const AGENT_VERSION = '\([^']*\)'.*/\1/p" node-agent/src/admin.ts)"
echo "    New agent: ${NEW_VERSION:-?}"

# ------------------------------------------------------------ 2. backup
step "2/4  Backing up the running agent"
BACKUP="$AGENT_DIR.bak-$(date +%Y%m%d-%H%M%S)"
cp -a "$AGENT_DIR" "$BACKUP"
cp -a /etc/systemd/system/opsvpn-agent.service "$BACKUP/.opsvpn-agent.service" 2>/dev/null || true
echo "    Saved to $BACKUP"
# keep the three newest backups
ls -1dt "$AGENT_DIR".bak-* 2>/dev/null | tail -n +4 | xargs -r rm -rf

rollback() {
  warn "Update failed — restoring the previous agent from $BACKUP"
  systemctl stop opsvpn-agent.service 2>/dev/null || true
  rm -rf "$AGENT_DIR"
  cp -a "$BACKUP" "$AGENT_DIR"
  if [[ -f "$AGENT_DIR/.opsvpn-agent.service" ]]; then
    cp "$AGENT_DIR/.opsvpn-agent.service" /etc/systemd/system/opsvpn-agent.service
    rm -f "$AGENT_DIR/.opsvpn-agent.service"
  fi
  systemctl daemon-reload
  systemctl restart opsvpn-agent.service || true
  sleep 3
  if [[ -n "$(health)" ]]; then warn "The previous agent ($OLD_VERSION) is running again."; else warn "The previous agent did not start either: journalctl -u opsvpn-agent -n 50"; fi
  warn "Logs of the failed attempt: $LOG and journalctl -u opsvpn-agent -n 80 --no-pager"
  exit 1
}

# ------------------------------------------------------------ 3. install
step "3/4  Installing the new agent"
# opsvpn-enable-api.sh reads this node's settings from the current .env and keeps them.
LOG=/root/opsvpn/node-update.log   # contains the panel token: root-only
( umask 077; : > "$LOG" )
if ! bash "$SRC_DIR/server/opsvpn-enable-api.sh" > "$LOG" 2>&1; then
  grep -v -i "token" "$LOG" | tail -n 30 >&2
  rollback
fi
grep -E "^==> (Installing|Node domain)" "$LOG" || true

# ------------------------------------------------------------ 4. check
step "4/4  Checking"
RUNNING=""
for _ in $(seq 1 20); do
  RUNNING="$(health | version_of)"
  [[ -n "$RUNNING" ]] && break
  sleep 1
done
if [[ -z "$RUNNING" ]]; then
  warn "The new agent is not answering."
  journalctl -u opsvpn-agent -n 20 --no-pager >&2 || true
  rollback
fi
if [[ -n "$NEW_VERSION" && "$RUNNING" != "$NEW_VERSION" ]]; then
  warn "The agent answers with version $RUNNING, expected $NEW_VERSION."
  rollback
fi
rm -f "$BACKUP/.opsvpn-agent.service"

echo
echo "Done. Node agent: $OLD_VERSION → $RUNNING"
echo "    Domain : $(env_val DOMAIN)"
echo "    Node   : $(env_val NODE_NAME) ($(env_val NODE_COUNTRY))"
echo "    Panel  : no change needed (same URL and token)"
echo "    Backup : $BACKUP (delete it once everything works)"
echo "    Full log: $LOG"
