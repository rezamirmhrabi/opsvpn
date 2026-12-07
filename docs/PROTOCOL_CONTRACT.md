# OpsVPN Architecture & Protocol Contract

## 1. Server Standard (`opsvpn-install.sh`)

Every OpsVPN VPS node runs Ubuntu 24.04 LTS with:

| Protocol | Transport / Port | Auth Mechanism | Client Subnet | Private DNS |
| --- | --- | --- | --- | --- |
| WireGuard | UDP 51820 | Curve25519 per-device key + PSK | `10.40.0.2` – `10.40.255.254` | `10.99.0.1` |
| IKEv2 / IPsec | UDP 500, 4500 + ESP | EAP-MSCHAPv2 via FreeRADIUS | `10.10.0.0/16` | `10.99.0.1` |
| OpenVPN | UDP 1194 / TCP 8443 | TLS-crypt + `auth-user-pass` via FreeRADIUS | `10.20.0.0/16` / `10.21.0.0/16` | `10.99.0.1` |
| Cisco AnyConnect (`ocserv`) | TCP/UDP 443 | HTTPS/DTLS + RADIUS | `10.30.0.0/16` | `10.99.0.1` |

### Critical Fixes Applied to `opsvpn-install.sh`
The pasted script had several missing `$` and `\` characters (typical of chat copy-paste):
- `RADIUS_SECRET="$(gen 32)"` and `DB_PASS="$(gen 32)"`
- Line continuations `\` restored in `apt-get install`, `psql`, `sed -i`, and `printf`
- `$1`, `$2`, `$N`, `$PREFIX`, `$((i/256))`, `$(wg genkey)`, `$(echo "$PRIV" | wg pubkey)`, `$(wg genpsk)` restored in `opsvpn-wg`
- `sed` capture group `\1` fixed with `-E` so FreeRADIUS SQL & `sites-available/default` patch cleanly

---

## 2. Central Control Plane & Node Agent API Contract

### Central Backend (NestJS — `backend/`)
Base URL: `https://api.opsvpn.com/api/v1`

- `POST /auth/login`
  - Body: `{ "username": "...", "password": "..." }`
  - Returns: `{ "accessToken": "...", "refreshToken": "...", "user": { "username": "...", "maxDevices": 5 } }`
- `POST /auth/refresh`
  - Body: `{ "refreshToken": "..." }`
- `GET /servers` *(Bearer JWT)*
  - Returns list of active VPS nodes with supported protocols, ports, DNS (`10.99.0.1`), and node load.
- `POST /devices/wireguard/register` *(Bearer JWT)*
  - Body: `{ "serverId": "us1", "deviceId": "uuid", "deviceName": "Pixel 8", "platform": "android", "publicKey": "<base64-pubkey>" }`
  - Backend checks device limit (`maxDevices`), calls the target VPS `node-agent` to register the peer and allocate an IP in `10.40.x.y/32`, and returns:
    ```json
    {
      "assignedIp": "10.40.0.2/32",
      "serverPublicKey": "<base64-server-pub>",
      "presharedKey": "<base64-psk>",
      "endpoint": "us1.opsvpn.com:51820",
      "dns": "10.99.0.1",
      "allowedIps": ["0.0.0.0/0", "::/0"],
      "mtu": 1420,
      "persistentKeepalive": 25
    }
    ```
- `DELETE /devices/wireguard/:serverId/:deviceId` *(Bearer JWT)*
- `GET /servers/:serverId/profiles/ikev2` *(Bearer JWT)*
  - Returns `{ "serverAddress": "us1.opsvpn.com", "remoteId": "us1.opsvpn.com", "authMethod": "EAP-MSCHAPv2", "dns": "10.99.0.1" }`
- `GET /servers/:serverId/profiles/openvpn?transport=udp|tcp` *(Bearer JWT)*
  - Returns `{ "transport": "udp", "port": 1194, "ovpnProfile": "<raw .ovpn file content>", "dns": "10.99.0.1" }`
- `GET /servers/:serverId/profiles/openconnect` *(Bearer JWT)*
  - Returns `{ "serverUrl": "https://us1.opsvpn.com:443", "port": 443, "protocol": "anyconnect", "dns": "10.99.0.1" }`

### VPS Node Agent (`node-agent/`)
Runs on each VPN VPS (`systemd` service, bound to `0.0.0.0:9443` protected by `X-OpsVPN-Agent-Secret` + IP allowlist in nftables / TLS reverse proxy).
- `POST /agent/v1/wireguard/peers` — allocates `10.40.x.y/32`, generates PSK, updates `wg0.conf` + `wg set wg0`, returns WireGuard tunnel config.
- `DELETE /agent/v1/wireguard/peers/:peerKey` — removes peer from `wg0.conf` + `wg set wg0`.
- `GET /agent/v1/openvpn/profile/:transport` — reads `/root/opsvpn/clients/opsvpn-<domain>-<udp|tcp>.ovpn`.
- `POST /agent/v1/radius/users` / `DELETE /agent/v1/radius/users/:username` — syncs user credentials into PostgreSQL `radius.radcheck` (so IKEv2, OpenVPN, and Cisco/ocserv all authenticate seamlessly).
- `GET /agent/v1/health` — returns live `wg show`, active RADIUS sessions, CPU/load.
