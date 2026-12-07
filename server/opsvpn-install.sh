#!/usr/bin/env bash
# =============================================================================
# OpsVPN — all-in-one node installer (single VPS)
# Target OS : Ubuntu 24.04 LTS (fresh server, run as root)
# Installs  : FreeRADIUS + PostgreSQL (central auth & accounting)
#             strongSwan  — IKEv2/IPsec, EAP-MSCHAPv2 via RADIUS   UDP 500/4500
#             OpenVPN     — UDP 1194 + TCP 8443, user/pass via RADIUS
#             ocserv      — Cisco AnyConnect compatible, TCP/UDP 443
#             Unbound     — private no-log DNS for VPN clients
#             nftables firewall + NAT, fail2ban, Let's Encrypt
#             WireGuard   — UDP 51820, per-device keys (opsvpn-wg)
# Protocols (1 = install, 0 = skip). Default: IKEv2 + WireGuard only.
#   ENABLE_IKEV2=1  ENABLE_WIREGUARD=1  ENABLE_OPENVPN=0  ENABLE_OCSERV=0
# Usage:
#   DOMAIN=us1.opsvpn.com EMAIL=admin@opsvpn.com bash opsvpn-install.sh
#   ENABLE_OPENVPN=1 ENABLE_OCSERV=1 DOMAIN=us1.opsvpn.com EMAIL=admin@opsvpn.com bash opsvpn-install.sh
# =============================================================================
set -euo pipefail

# ----------------------------- settings --------------------------------------
DOMAIN="${DOMAIN:?Set DOMAIN, e.g. DOMAIN=us1.opsvpn.com}"
EMAIL="${EMAIL:?Set EMAIL for LetsEncrypt}"
SSH_PORT="${SSH_PORT:-22}"

ENABLE_IKEV2="${ENABLE_IKEV2:-1}"
ENABLE_WIREGUARD="${ENABLE_WIREGUARD:-1}"
ENABLE_OPENVPN="${ENABLE_OPENVPN:-0}"
ENABLE_OCSERV="${ENABLE_OCSERV:-0}"
ENABLE_BROWSER_PROXY="${ENABLE_BROWSER_PROXY:-1}"
PROXY_PORT="${PROXY_PORT:-9444}"

IKEV2_NET="10.10.0.0/16"
WG_PREFIX="10.40"           # WireGuard clients: 10.40.0.2 - 10.40.255.254
WG_PORT=51820
OVPN_UDP_NET="10.20.0.0";  OVPN_TCP_NET="10.21.0.0";  OVPN_MASK="255.255.0.0"
OCSERV_NET="10.30.0.0";    OCSERV_MASK="255.255.0.0"
DNS_IP="10.99.0.1"          # Unbound listens here (dummy interface)
OVPN_TCP_PORT=8443          # TCP 443 is used by ocserv

BASE=/root/opsvpn
mkdir -p "$BASE/clients"
chmod 700 "$BASE"

log()  { echo -e "\n\033[1;35m==> $*\033[0m"; }
gen()  { openssl rand -base64 36 | tr -dc 'A-Za-z0-9' | head -c "${1:-32}"; }

[[ $EUID -eq 0 ]] || { echo "Run as root"; exit 1; }
grep -q 'VERSION_ID="24.04"' /etc/os-release || echo "Warning: tested on Ubuntu 24.04 only"

# Reuse secrets on re-run, otherwise generate
if [[ -f "$BASE/.secrets" ]]; then
  source "$BASE/.secrets"
else
  RADIUS_SECRET="$(gen 32)"
  DB_PASS="$(gen 32)"
  echo "RADIUS_SECRET=$RADIUS_SECRET" >  "$BASE/.secrets"
  echo "DB_PASS=$DB_PASS"             >> "$BASE/.secrets"
  chmod 600 "$BASE/.secrets"
fi
# Remember the node domain for opsvpn-enable-api.sh
echo "DOMAIN=$DOMAIN" > "$BASE/node.env"

WAN_IF="$(ip route get 1.1.1.1 | awk '{for(i=1;i<=NF;i++) if($i=="dev"){print $(i+1); exit}}')"
PUBLIC_IP="$(ip -4 route get 1.1.1.1 | awk '{for(i=1;i<=NF;i++) if($i=="src"){print $(i+1); exit}}')"

# ----------------------------- packages --------------------------------------
log "Installing packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get upgrade -y
apt-get install -y \
  nftables fail2ban unattended-upgrades certbot unbound \
  postgresql freeradius freeradius-postgresql freeradius-utils \
  strongswan strongswan-swanctl charon-systemd libcharon-extra-plugins libstrongswan-extra-plugins \
  openvpn openvpn-auth-radius easy-rsa \
  ocserv libradcli4 \
  wireguard wireguard-tools qrencode \
  curl ca-certificates jq

# --------------------------- kernel / sysctl ---------------------------------
log "Kernel tuning"
cat > /etc/sysctl.d/99-opsvpn.conf <<EOF
net.ipv4.ip_forward = 1
net.ipv6.conf.all.disable_ipv6 = 1
net.ipv6.conf.default.disable_ipv6 = 1
net.core.default_qdisc = fq
net.ipv4.tcp_congestion_control = bbr
net.ipv4.conf.all.accept_redirects = 0
net.ipv4.conf.all.send_redirects = 0
net.ipv4.tcp_mtu_probing = 1
net.core.rmem_max = 16777216
net.core.wmem_max = 16777216
EOF
sysctl --system >/dev/null

# --------------------------- private DNS -------------------------------------
log "Private DNS (Unbound on $DNS_IP, no query logs)"
cat > /etc/systemd/network/50-opsdns.netdev <<EOF
[NetDev]
Name=opsdns
Kind=dummy
EOF
cat > /etc/systemd/network/50-opsdns.network <<EOF
[Match]
Name=opsdns
[Network]
Address=$DNS_IP/32
EOF
systemctl restart systemd-networkd

cat > /etc/unbound/unbound.conf.d/opsvpn.conf <<EOF
server:
  interface: $DNS_IP
  ip-freebind: yes
  access-control: 0.0.0.0/0 refuse
  access-control: 10.0.0.0/8 allow
  verbosity: 0
  log-queries: no
  log-replies: no
  hide-identity: yes
  hide-version: yes
  qname-minimisation: yes
  prefetch: yes
EOF
systemctl enable --now unbound
systemctl restart unbound

# ------------------------------ firewall -------------------------------------
log "Firewall (nftables) + NAT on $WAN_IF"
TCP_PORTS="80"; UDP_PORTS=""
[[ $ENABLE_IKEV2 == 1 ]]     && UDP_PORTS="$UDP_PORTS, 500, 4500"
[[ $ENABLE_WIREGUARD == 1 ]] && UDP_PORTS="$UDP_PORTS, $WG_PORT"
[[ $ENABLE_OPENVPN == 1 ]]   && { TCP_PORTS="$TCP_PORTS, $OVPN_TCP_PORT"; UDP_PORTS="$UDP_PORTS, 1194"; }
[[ $ENABLE_OCSERV == 1 ]]    && { TCP_PORTS="$TCP_PORTS, 443"; UDP_PORTS="$UDP_PORTS, 443"; }
[[ $ENABLE_BROWSER_PROXY == 1 ]] && TCP_PORTS="$TCP_PORTS, $PROXY_PORT"
UDP_PORTS="${UDP_PORTS#, }"
UDP_RULE=""; [[ -n $UDP_PORTS ]] && UDP_RULE="    udp dport { $UDP_PORTS } accept"

cat > /etc/nftables.conf <<EOF
#!/usr/sbin/nft -f
flush ruleset
table inet filter {
  chain input {
    type filter hook input priority 0; policy drop;
    iif lo accept
    ct state established,related accept
    ct state invalid drop
    ip protocol icmp accept
    tcp dport $SSH_PORT accept
    tcp dport { $TCP_PORTS } accept
$UDP_RULE
    ip protocol esp accept
    ip saddr 10.0.0.0/8 udp dport 53 ip daddr $DNS_IP accept
    ip saddr 10.0.0.0/8 tcp dport 53 ip daddr $DNS_IP accept
  }
  chain forward {
    type filter hook forward priority 0; policy drop;
    ct state established,related accept
    ip saddr 10.0.0.0/8 ip daddr 10.0.0.0/8 drop          # client isolation
    ip saddr 10.0.0.0/8 tcp dport 25 drop                  # no outbound SMTP (anti-spam)
    ip saddr 10.0.0.0/8 oifname "$WAN_IF" accept
  }
  chain output { type filter hook output priority 0; policy accept; }
}
table inet mangle {
  chain forward {
    type filter hook forward priority -150;
    tcp flags syn tcp option maxseg size set rt mtu       # MSS clamping
  }
}
table ip nat {
  chain postrouting {
    type nat hook postrouting priority 100;
    ip saddr 10.0.0.0/8 oifname "$WAN_IF" masquerade
  }
}
EOF
systemctl enable --now nftables
nft -f /etc/nftables.conf

cat > /etc/fail2ban/jail.d/sshd.local <<EOF
[sshd]
enabled = true
port = $SSH_PORT
maxretry = 5
bantime = 1h
EOF
systemctl enable --now fail2ban
systemctl restart fail2ban

# --------------------------- TLS certificate ---------------------------------
log "Let's Encrypt certificate for $DOMAIN"
if [[ ! -d /etc/letsencrypt/live/$DOMAIN ]]; then
  certbot certonly --standalone --non-interactive --agree-tos -m "$EMAIL" -d "$DOMAIN" --key-type rsa
fi
LE=/etc/letsencrypt/live/$DOMAIN
cat > /etc/letsencrypt/renewal-hooks/deploy/opsvpn.sh <<EOF
#!/bin/bash
cp $LE/cert.pem    /etc/swanctl/x509/opsvpn.pem
cp $LE/chain.pem   /etc/swanctl/x509ca/le-chain.pem
cp $LE/privkey.pem /etc/swanctl/private/opsvpn.key
chmod 600 /etc/swanctl/private/opsvpn.key
swanctl --load-creds >/dev/null 2>&1 || true
systemctl restart ocserv || true
systemctl restart opsvpn-agent 2>/dev/null || true
EOF
chmod +x /etc/letsencrypt/renewal-hooks/deploy/opsvpn.sh

# ----------------------- PostgreSQL + FreeRADIUS -----------------------------
log "PostgreSQL + FreeRADIUS"
systemctl enable --now postgresql
sudo -u postgres psql -tc "SELECT 1 FROM pg_roles WHERE rolname='radius'" | grep -q 1 || \
  sudo -u postgres psql -c "CREATE ROLE radius LOGIN PASSWORD '$DB_PASS';"
sudo -u postgres psql -c "ALTER ROLE radius PASSWORD '$DB_PASS';" >/dev/null
sudo -u postgres psql -tc "SELECT 1 FROM pg_database WHERE datname='radius'" | grep -q 1 || {
  sudo -u postgres psql -c "CREATE DATABASE radius OWNER radius;"
  PGPASSWORD="$DB_PASS" psql -h 127.0.0.1 -U radius -d radius \
    -f /etc/freeradius/3.0/mods-config/sql/main/postgresql/schema.sql
}

RAD=/etc/freeradius/3.0
sed -i -E \
  -e 's/^(\s*)dialect = .*/\1dialect = "postgresql"/' \
  -e 's/^(\s*)driver = .*/\1driver = "rlm_sql_${dialect}"/' \
  -e 's/^(\s*)#?\s*server = .*/\1server = "127.0.0.1"/' \
  -e 's/^(\s*)#?\s*port = .*/\1port = 5432/' \
  -e 's/^(\s*)#?\s*login = .*/\1login = "radius"/' \
  -e "s|^(\s*)#?\s*password = .*|\1password = \"$DB_PASS\"|" \
  -e 's/^(\s*)radius_db = .*/\1radius_db = "radius"/' \
  -e 's/^(\s*)#?\s*read_clients = .*/\1read_clients = no/' \
  $RAD/mods-available/sql
ln -sf $RAD/mods-available/sql $RAD/mods-enabled/sql

sed -i 's/default_eap_type = md5/default_eap_type = mschapv2/' $RAD/mods-available/eap
sed -i -E '/^session \{/,/^\}/ s/^(\s*)#\s*sql$/\1sql/' $RAD/sites-available/default

cat > $RAD/clients.conf <<EOF
client localhost {
  ipaddr = 127.0.0.1
  secret = $RADIUS_SECRET
  require_message_authenticator = no
  nas_type = other
}
EOF
sed -i -E 's/^(\s*)ipaddr = \*/\1ipaddr = 127.0.0.1/' $RAD/sites-available/default
chown -R freerad:freerad $RAD
systemctl enable freeradius
systemctl restart freeradius

cat > /usr/local/bin/opsvpn-user <<EOF
#!/bin/bash
set -euo pipefail
export PGPASSWORD='$DB_PASS'
EOF
cat >> /usr/local/bin/opsvpn-user <<'USEREOF'
AGENT_ENV=/opt/opsvpn-node-agent/.env
# Values are passed as psql variables (:'u'), never pasted into the SQL text.
PSQL() { psql -h 127.0.0.1 -U radius -d radius -v ON_ERROR_STOP=1 -tA "$@"; }
agent_env() { sed -n "s/^$1=//p" "$AGENT_ENV" | tail -n1; }

# Disconnect live IKEv2 / Cisco sessions of a user (WireGuard is handled by the agent).
kick_sessions() {
  local u="$1" id
  if command -v occtl >/dev/null 2>&1; then occtl disconnect user "$u" >/dev/null 2>&1 || true; fi
  if command -v swanctl >/dev/null 2>&1; then
    swanctl --list-sas 2>/dev/null | awk -v u="$u" -v q="'" '
      /^[^ ].*: #[0-9]+,/ { id=$2; sub(/^#/, "", id); sub(/,$/, "", id) }
      index($0, "EAP: " q u q) { print id }' | sort -u | while read -r id; do
        swanctl --terminate --ike-id "$id" >/dev/null 2>&1 || true
      done || true
  fi
}

case "${1:-}" in
add)
  [[ -n "${2:-}" && -n "${3:-}" ]] || { echo "usage: opsvpn-user add <user> <pass> [max_devices]"; exit 1; }
  N="${4:-5}"
  [[ "$N" =~ ^[0-9]+$ && "$N" -ge 1 ]] || { echo "max_devices must be a positive number"; exit 1; }
  PSQL -v u="$2" -v p="$3" -v n="$N" >/dev/null <<'SQL'
BEGIN;
DELETE FROM radcheck WHERE username = :'u';
INSERT INTO radcheck(username, attribute, op, value) VALUES
  (:'u', 'Cleartext-Password', ':=', :'p'),
  (:'u', 'Simultaneous-Use', ':=', :'n');
COMMIT;
SQL
  echo "User $2 added (max $N devices)";;
del)
  [[ -n "${2:-}" ]] || { echo "usage: opsvpn-user del <user>"; exit 1; }
  U="$2"; DONE=0
  # Prefer the agent: it also revokes the user's WireGuard peers immediately.
  if [[ -f $AGENT_ENV ]] && systemctl is-active --quiet opsvpn-agent 2>/dev/null; then
    ENC="$(jq -rn --arg u "$U" '$u|@uri')"
    if curl -fsS -X DELETE "http://127.0.0.1:$(agent_env AGENT_PORT)/agent/v1/radius/users/$ENC" \
         -H "X-OpsVPN-Agent-Secret: $(agent_env AGENT_SECRET)" >/dev/null; then
      DONE=1
    fi
  fi
  if [[ $DONE -eq 0 ]]; then
    PSQL -v u="$U" >/dev/null <<'SQL'
DELETE FROM radcheck WHERE username = :'u';
DELETE FROM radreply WHERE username = :'u';
SQL
    echo "Note: WireGuard peers are revoked by opsvpn-agent within a minute once it runs."
  fi
  kick_sessions "$U"
  echo "User $U removed";;
list)
  PSQL -c "SELECT DISTINCT username FROM radcheck ORDER BY 1;";;
online)
  PSQL -c "SELECT username, nasipaddress, framedipaddress, acctstarttime FROM radacct WHERE acctstoptime IS NULL;";;
*) echo "usage: opsvpn-user add|del|list|online";;
esac
USEREOF
chmod 700 /usr/local/bin/opsvpn-user

# ------------------------------ strongSwan -----------------------------------
if [[ $ENABLE_IKEV2 == 1 ]]; then
  log "strongSwan (IKEv2)"
  install -d -m 700 /etc/swanctl/private /etc/swanctl/x509 /etc/swanctl/x509ca
  cp $LE/cert.pem /etc/swanctl/x509/opsvpn.pem
  cp $LE/chain.pem /etc/swanctl/x509ca/le-chain.pem
  cp $LE/privkey.pem /etc/swanctl/private/opsvpn.key
  chmod 600 /etc/swanctl/private/opsvpn.key

  cat > /etc/strongswan.d/charon/eap-radius.conf <<EOF
eap-radius {
  load = yes
  accounting = yes
  accounting_interval = 300
  servers {
    local {
      address = 127.0.0.1
      secret = $RADIUS_SECRET
      auth_port = 1812
      acct_port = 1813
    }
  }
}
EOF

  cat > /etc/swanctl/conf.d/opsvpn.conf <<EOF
connections {
  ikev2-eap {
    version = 2
    proposals = aes256gcm16-prfsha384-ecp384,aes256gcm16-prfsha256-ecp256,aes256-sha256-modp2048,aes256-sha1-modp2048
    send_cert = always
    unique = never
    mobike = yes
    dpd_delay = 30s
    rekey_time = 0
    pools = ikev2-pool
    local {
      auth = pubkey
      certs = opsvpn.pem
      id = @$DOMAIN
    }
    remote {
      auth = eap-radius
      eap_id = %any
    }
    children {
      net {
        local_ts = 0.0.0.0/0
        esp_proposals = aes256gcm16,aes256-sha256,aes256-sha1
        dpd_action = clear
        rekey_time = 0
      }
    }
  }
}
pools {
  ikev2-pool {
    addrs = $IKEV2_NET
    dns = $DNS_IP
  }
}
EOF
  systemctl enable strongswan
  systemctl restart strongswan
  sleep 2
  swanctl --load-all
else
  systemctl disable --now strongswan 2>/dev/null || true
fi

# ------------------------------- OpenVPN -------------------------------------
if [[ $ENABLE_OPENVPN == 1 ]]; then
  log "OpenVPN (UDP 1194 + TCP $OVPN_TCP_PORT)"
  OV=/etc/openvpn/server
  if [[ ! -f $OV/pki/ca.crt ]]; then
    rm -rf /etc/openvpn/easy-rsa && make-cadir /etc/openvpn/easy-rsa
    cd /etc/openvpn/easy-rsa
    export EASYRSA_BATCH=1 EASYRSA_ALGO=ec EASYRSA_CURVE=prime256v1
    ./easyrsa init-pki
    EASYRSA_REQ_CN="OpsVPN CA" ./easyrsa build-ca nopass
    ./easyrsa build-server-full server nopass
    mkdir -p $OV/pki
    cp pki/ca.crt pki/issued/server.crt pki/private/server.key $OV/pki/
    openvpn --genkey secret $OV/pki/tc.key
    chmod 600 $OV/pki/server.key $OV/pki/tc.key
    cd - >/dev/null
  fi

  PLUGIN=/usr/lib/openvpn/radiusplugin.so
  for M in udp tcp; do
    if [[ $M == udp ]]; then PROTO="udp"; PORT=1194; NET=$OVPN_UDP_NET; else PROTO="tcp-server"; PORT=$OVPN_TCP_PORT; NET=$OVPN_TCP_NET; fi
    mkdir -p $OV/ccd-$M
    cat > $OV/radius-$M.cnf <<EOF
NAS-Identifier=opsvpn-ovpn-$M
Service-Type=5
Framed-Protocol=1
NAS-Port-Type=5
NAS-IP-Address=127.0.0.1
OpenVPNConfig=$OV/$M.conf
subnet=$OVPN_MASK
overwriteccfiles=true
nonfatalaccounting=false
server
{
  acctport=1813
  authport=1812
  name=127.0.0.1
  retry=1
  wait=2
  sharedsecret=$RADIUS_SECRET
}
EOF
    chmod 600 $OV/radius-$M.cnf
    cat > $OV/$M.conf <<EOF
port $PORT
proto $PROTO
dev tun-$M
dev-type tun
topology subnet
server $NET $OVPN_MASK
ca $OV/pki/ca.crt
cert $OV/pki/server.crt
key $OV/pki/server.key
dh none
ecdh-curve prime256v1
tls-crypt $OV/pki/tc.key
tls-version-min 1.2
data-ciphers AES-256-GCM:CHACHA20-POLY1305:AES-128-GCM
auth SHA256
verify-client-cert none
username-as-common-name
client-config-dir $OV/ccd-$M
plugin $PLUGIN $OV/radius-$M.cnf
push "redirect-gateway def1 bypass-dhcp"
push "dhcp-option DNS $DNS_IP"
push "block-outside-dns"
keepalive 10 60
persist-key
persist-tun
user nobody
group nogroup
verb 1
status /run/openvpn-$M.status 60
EOF
    [[ $M == udp ]] && echo "explicit-exit-notify 1" >> $OV/$M.conf
    systemctl enable openvpn-server@$M
    systemctl restart openvpn-server@$M
  done

  for M in udp tcp; do
    if [[ $M == udp ]]; then PROTO=udp; PORT=1194; else PROTO=tcp; PORT=$OVPN_TCP_PORT; fi
    cat > "$BASE/clients/opsvpn-$DOMAIN-$M.ovpn" <<EOF
client
dev tun
proto $PROTO
remote $DOMAIN $PORT
resolv-retry infinite
nobind
persist-key
persist-tun
remote-cert-tls server
auth-user-pass
auth-nocache
data-ciphers AES-256-GCM:CHACHA20-POLY1305:AES-128-GCM
auth SHA256
verb 3
<ca>
$(cat $OV/pki/ca.crt)
</ca>
<tls-crypt>
$(cat $OV/pki/tc.key)
</tls-crypt>
EOF
  done
fi

# ------------------------------- ocserv --------------------------------------
if [[ $ENABLE_OCSERV == 1 ]]; then
  log "ocserv (Cisco AnyConnect compatible, TCP/UDP 443)"
  mkdir -p /etc/radcli
  cat > /etc/radcli/radiusclient.conf <<EOF
nas-identifier opsvpn-ocserv
authserver 127.0.0.1
acctserver 127.0.0.1
servers /etc/radcli/servers
dictionary /etc/radcli/dictionary
default_realm
radius_timeout 10
radius_retries 3
bindaddr *
EOF
  echo "127.0.0.1 $RADIUS_SECRET" > /etc/radcli/servers
  chmod 600 /etc/radcli/servers
  if [[ ! -f /etc/radcli/dictionary ]]; then
    echo "Warning: /etc/radcli/dictionary missing — copying FreeRADIUS base dictionary"
    cp /usr/share/freeradius/dictionary.rfc2865 /etc/radcli/dictionary
  fi

  cat > /etc/ocserv/ocserv.conf <<EOF
auth = "radius[config=/etc/radcli/radiusclient.conf,groupconfig=true]"
acct = "radius[config=/etc/radcli/radiusclient.conf]"
stats-report-time = 300
tcp-port = 443
udp-port = 443
run-as-user = nobody
run-as-group = daemon
socket-file = /run/ocserv-socket
server-cert = $LE/fullchain.pem
server-key = $LE/privkey.pem
isolate-workers = true
max-clients = 0
max-same-clients = 5
keepalive = 32400
dpd = 90
mobile-dpd = 1800
switch-to-tcp-timeout = 25
try-mtu-discovery = true
tls-priorities = "NORMAL:%SERVER_PRECEDENCE:%COMPAT:-VERS-SSL3.0:-VERS-TLS1.0:-VERS-TLS1.1"
auth-timeout = 240
min-reauth-time = 300
cookie-timeout = 300
deny-roaming = false
rekey-time = 172800
rekey-method = ssl
use-occtl = true
pid-file = /run/ocserv.pid
device = vpns
predictable-ips = true
default-domain = $DOMAIN
ipv4-network = $OCSERV_NET
ipv4-netmask = $OCSERV_MASK
dns = $DNS_IP
tunnel-all-dns = true
ping-leases = false
cisco-client-compat = true
dtls-legacy = true
EOF
  systemctl enable ocserv
  systemctl restart ocserv
else
  systemctl disable --now ocserv 2>/dev/null || true
fi

# ------------------------------ WireGuard ------------------------------------
if [[ $ENABLE_WIREGUARD == 1 ]]; then
  log "WireGuard (UDP $WG_PORT)"
  install -d -m 700 /etc/wireguard /etc/wireguard/clients
  if [[ ! -f /etc/wireguard/server.key ]]; then
    wg genkey | tee /etc/wireguard/server.key | wg pubkey > /etc/wireguard/server.pub
    chmod 600 /etc/wireguard/server.key
  fi
  if [[ ! -f /etc/wireguard/wg0.conf ]]; then
    cat > /etc/wireguard/wg0.conf <<EOF
[Interface]
Address = $WG_PREFIX.0.1/16
ListenPort = $WG_PORT
PrivateKey = $(cat /etc/wireguard/server.key)
SaveConfig = false
EOF
    chmod 600 /etc/wireguard/wg0.conf
  fi
  systemctl enable wg-quick@wg0
  systemctl restart wg-quick@wg0

  cat > /usr/local/bin/opsvpn-wg <<EOF
#!/bin/bash
set -e
CONF=/etc/wireguard/wg0.conf; DIR=/etc/wireguard/clients
ENDPOINT="$DOMAIN:$WG_PORT"; DNS="$DNS_IP"; PREFIX="$WG_PREFIX"
EOF
  cat >> /usr/local/bin/opsvpn-wg <<'WGEOF'
SRV_PUB=$(cat /etc/wireguard/server.pub)
reload() { wg syncconf wg0 <(wg-quick strip wg0); }
name() { echo "${1//[^A-Za-z0-9_-]/}-${2//[^A-Za-z0-9_-]/}"; }
case "$1" in
add)
  [[ -n "$2" && -n "$3" ]] || { echo "usage: opsvpn-wg add <user> <device>"; exit 1; }
  N=$(name "$2" "$3"); L="cli.$N"   # cli.* labels are never touched by opsvpn-agent
  grep -qE "^# client: (cli\.)?$N\$" $CONF && { echo "$N already exists"; exit 1; }
  IP=""
  for i in $(seq 2 65533); do
    [[ $((i%256)) -eq 0 || $((i%256)) -eq 255 ]] && continue
    C="$PREFIX.$((i/256)).$((i%256))"
    grep -q "AllowedIPs = $C/32" $CONF || { IP=$C; break; }
  done
  [[ -n $IP ]] || { echo "address pool full"; exit 1; }
  PRIV=$(wg genkey); PUB=$(echo "$PRIV" | wg pubkey); PSK=$(wg genpsk)
  printf '\n# client: %s\n[Peer]\nPublicKey = %s\nPresharedKey = %s\nAllowedIPs = %s/32\n# end: %s\n' \
    "$L" "$PUB" "$PSK" "$IP" "$L" >> $CONF
  cat > "$DIR/$N.conf" <<CFG
[Interface]
PrivateKey = $PRIV
Address = $IP/32
DNS = $DNS
[Peer]
PublicKey = $SRV_PUB
PresharedKey = $PSK
Endpoint = $ENDPOINT
AllowedIPs = 0.0.0.0/0
PersistentKeepalive = 25
CFG
  chmod 600 "$DIR/$N.conf"
  reload
  echo "Client config: $DIR/$N.conf"
  qrencode -t ansiutf8 < "$DIR/$N.conf";;
del)
  [[ -n "$2" && -n "$3" ]] || { echo "usage: opsvpn-wg del <user> <device>"; exit 1; }
  N=$(name "$2" "$3")
  # cli.<name> = added by this tool, <name> = added by older versions
  sed -i -E "/^# client: (cli\.)?$N\$/,/^# end: (cli\.)?$N\$/d" $CONF
  rm -f "$DIR/$N.conf"; reload; echo "$N removed";;
list)
  # v2.* = app devices, cli.* = added with this tool, others = added before the update
  grep "^# client:" $CONF | sed 's/# client: //' || true
  echo; wg show wg0 latest-handshakes;;
*) echo "usage: opsvpn-wg add|del <user> <device> | list";;
esac
WGEOF
  chmod 700 /usr/local/bin/opsvpn-wg
else
  systemctl disable --now wg-quick@wg0 2>/dev/null || true
fi

# --------------------------- automatic updates -------------------------------
dpkg-reconfigure -f noninteractive unattended-upgrades >/dev/null 2>&1 || true

# ------------------------------- summary -------------------------------------
cat > "$BASE/credentials.txt" <<EOF
OpsVPN node: $DOMAIN ($PUBLIC_IP)
Enabled    : IKEv2=$ENABLE_IKEV2 WireGuard=$ENABLE_WIREGUARD OpenVPN=$ENABLE_OPENVPN Cisco=$ENABLE_OCSERV
WireGuard  : UDP $WG_PORT — add devices with: opsvpn-wg add <user> <device>
IKEv2      : server $DOMAIN, remote ID $DOMAIN, username/password (EAP-MSCHAPv2)
OpenVPN    : $BASE/clients/opsvpn-$DOMAIN-udp.ovpn (UDP 1194)
             $BASE/clients/opsvpn-$DOMAIN-tcp.ovpn (TCP $OVPN_TCP_PORT)
Cisco      : $DOMAIN (AnyConnect / Cisco Secure Client / OpenConnect)
RADIUS secret : $RADIUS_SECRET
Postgres user : radius / $DB_PASS  (db: radius)
Manage users  : opsvpn-user add|del|list|online   (IKEv2 / OpenVPN / Cisco)
WireGuard     : opsvpn-wg add|del|list
EOF
chmod 600 "$BASE/credentials.txt"

log "Service status"
SERVICES="freeradius unbound nftables"
[[ $ENABLE_IKEV2 == 1 ]]     && SERVICES="$SERVICES strongswan"
[[ $ENABLE_WIREGUARD == 1 ]] && SERVICES="$SERVICES wg-quick@wg0"
[[ $ENABLE_OPENVPN == 1 ]]   && SERVICES="$SERVICES openvpn-server@udp openvpn-server@tcp"
[[ $ENABLE_OCSERV == 1 ]]    && SERVICES="$SERVICES ocserv"
for S in $SERVICES; do
  printf "  %-24s %s\n" "$S" "$(systemctl is-active "$S")"
done
echo
[[ $ENABLE_WIREGUARD == 1 ]] && echo "WireGuard test device:  opsvpn-wg add test iphone"
echo "Done. IKEv2 test user:  opsvpn-user add test 'StrongPass123' 3"
echo "Summary: $BASE/credentials.txt"
