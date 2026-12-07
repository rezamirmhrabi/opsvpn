# OpsVPN — Multi-Platform VPN Ecosystem

Monorepo implementing the **OpsVPN** server installer, central control-plane API, VPS node agent, and native VPN clients for **Android**, **Apple iOS**, and **Windows**.

## Repository Layout

- `server/opsvpn-install.sh` — Fixed Ubuntu 24.04 LTS all-in-one VPS installer (FreeRADIUS + PostgreSQL, strongSwan IKEv2, WireGuard, OpenVPN UDP/TCP, ocserv AnyConnect, Unbound private DNS on `10.99.0.1`, nftables, Let's Encrypt).
- `docs/PROTOCOL_CONTRACT.md` — Unified REST API & protocol specification.
- `node-agent/` — Lightweight Fastify + TypeScript daemon running on each VPS to allocate `10.40.x.y/32` WireGuard peers, serve `.ovpn` profiles, and sync users into FreeRADIUS PostgreSQL.
- `backend/` — Central NestJS + PostgreSQL control plane (JWT auth, server directory, device limit enforcement, WireGuard/IKEv2/OpenVPN/OpenConnect provisioning).
- `clients/android/` — Kotlin + Jetpack Compose (`minSdk 26`) with `VpnEngine` abstraction (`WireGuardEngine`, `Ikev2Engine`, `OpenVpnEngine`, `OpenConnectEngine`), `EncryptedSharedPreferences`, Foreground Service, and Quick Settings Tile.
- `clients/ios/` — SwiftUI + `NetworkExtension` (`project.yml` for XcodeGen), App Group shared Keychain, `CryptoKit` Curve25519 keypair generation, native `NEVPNProtocolIKEv2`, `WireGuardTunnelExtension`, `OpenVPNTunnelExtension`, and `OpenConnectTunnelExtension`.
- `clients/windows/` — `.NET 8` solution (`OpsVPN.Core` + `OpsVPN.Service` Windows Service over Named Pipe IPC + `OpsVPN.App` WPF desktop UI) supporting WireGuardNT, native Windows IKEv2 (`Add-VpnConnection` + `rasdial`), OpenVPN (`openvpn.exe` management socket), and OpenConnect (`openconnect.exe`).

## Quick Start

### 1. Provision a VPN Node (Ubuntu 24.04 VPS)
```bash
ENABLE_IKEV2=1 ENABLE_WIREGUARD=1 ENABLE_OPENVPN=1 ENABLE_OCSERV=1 \
  DOMAIN=us1.opsvpn.com EMAIL=admin@opsvpn.com bash server/opsvpn-install.sh
```
Then install the node agent (HTTPS API + browser proxy on `:9444`). It is safe to re-run after every `git pull` to update the agent; it keeps the existing `AGENT_SECRET`:
```bash
DOMAIN=us1.opsvpn.com bash server/opsvpn-enable-api.sh
```
Notes:
- `opsvpn-user del <user>` revokes the user's tokens and WireGuard peers immediately; the agent also removes peers of deleted users every 60 s.
- WireGuard peers made before this version are named `user-device`. The agent reports the ones that match no RADIUS user (`journalctl -u opsvpn-agent | grep Legacy`); delete them with `opsvpn-wg del <user> <device>`, or set `WG_PRUNE_LEGACY_ORPHANS=1` in `/opt/opsvpn-node-agent/.env`.
- The browser proxy only connects to public addresses on ports `PROXY_ALLOWED_PORTS` (default `80,443,8080,8443`). Repeated wrong passwords return HTTP 429 for 15 minutes.

### 2. Run Central Control Plane (`backend/`)
```bash
cd backend
cp .env.example .env   # fill JWT_SECRET, JWT_REFRESH_SECRET, ADMIN_API_KEY, POSTGRES_PASSWORD (openssl rand -hex 32)
docker compose up -d
npm ci && npm run build && set -a && . ./.env && set +a && npm start
```
The API refuses to start while any secret is missing or still a placeholder.

### 3. Build Clients
- **Android:** Open `clients/android/` in Android Studio (JDK 17, Android SDK 35). WireGuard and IKEv2 work out of the box; bundle `libovpn3.so` (`openvpn3` AAR) and `libopenconnect-jni.so` in `app/src/main/jniLibs/` to activate OpenVPN and Cisco AnyConnect natively.
- **iOS:** Run `xcodegen generate` inside `clients/ios/` (requires Xcode + Apple Developer NetworkExtension & App Groups provisioning profile). WireGuard (`WireGuardKit`) and native IKEv2 work out of the box; link `OpenVPNAdapter` and `libopenconnect.xcframework` for OpenVPN / AnyConnect extensions.
- **Windows:** Open `clients/windows/OpsVPN.sln` in Visual Studio 2022 (`.NET 8 SDK`). Install `OpsVPN.Service` as a Windows Service (`sc.exe create OpsVPNService binPath=...`) and place `wireguard.exe`, `openvpn.exe`, and `openconnect.exe` in `Drivers\` (or system PATH).
# opsvpn
