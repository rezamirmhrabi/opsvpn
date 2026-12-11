# OpsVPN — Multi-Platform VPN Ecosystem

Monorepo implementing the **OpsVPN** server installer, central control-plane API, VPS node agent, and native VPN clients for **Android**, **Apple iOS**, and **Windows**.

> 📘 **Full documentation (Persian / فارسی): [docs/README.md](docs/README.md)** — architecture, installing VPN nodes and the website/panel, the admin panel, the customer area, email verification, Google/Apple sign-in, apps, API reference, security, backups and troubleshooting.

## Repository Layout

- `server/opsvpn-install.sh` — Fixed Ubuntu 24.04 LTS all-in-one VPS installer (FreeRADIUS + PostgreSQL, strongSwan IKEv2, WireGuard, OpenVPN UDP/TCP, ocserv AnyConnect, Unbound private DNS on `10.99.0.1`, nftables, Let's Encrypt).
- `docs/PROTOCOL_CONTRACT.md` — Unified REST API & protocol specification.
- `node-agent/` — Lightweight Fastify + TypeScript daemon running on each VPS to allocate `10.40.x.y/32` WireGuard peers, serve `.ovpn` profiles, and sync users into FreeRADIUS PostgreSQL.
- `panel/` — Admin panel (Fastify API + React UI, light theme): users, live sessions, WireGuard devices, traffic charts, multi-server management, 2FA and audit log. Installed on its own server with `panel/install.sh`.
- `landing/` — Public website (English + Persian) with the customer area at `/account` (sign-up with email code, dashboard, devices, renewal). Plans, links and app files come from the panel. Installed with `landing/install.sh` (or `server/opsvpn-web-deploy.sh` together with the panel).
- `backend/` — Central NestJS + PostgreSQL control plane (JWT auth, server directory, device limit enforcement, WireGuard/IKEv2/OpenVPN/OpenConnect provisioning).
- `clients/android/` — Kotlin + Jetpack Compose (`minSdk 26`) with `VpnEngine` abstraction (`WireGuardEngine`, `Ikev2Engine`, `OpenVpnEngine`, `OpenConnectEngine`), `EncryptedSharedPreferences`, Foreground Service, and Quick Settings Tile.
- `clients/ios/` — SwiftUI + `NetworkExtension` (`project.yml` for XcodeGen), App Group shared Keychain, `CryptoKit` Curve25519 keypair generation, native `NEVPNProtocolIKEv2`, `WireGuardTunnelExtension`, `OpenVPNTunnelExtension`, and `OpenConnectTunnelExtension`.
- `clients/macos/` — SwiftUI menu-bar app + `.pkg` installer. The installer bundles WireGuard, OpenVPN and OpenConnect (with their libraries) and a root helper with a sudoers rule, so connecting never asks for the Mac password.
- `clients/browser-extension/` — Chrome/Edge/Brave (MV3) and Firefox extension: sign in / sign up, location picker, proxies the browser through the node's authenticated HTTPS proxy (`:9444`), WebRTC-leak block.
- `clients/windows/` — `.NET 8` solution: `OpsVPN.Core` (API, validation, config builders, kill-switch rules; unit-tested), `OpsVPN.Service` (LocalSystem service behind an authenticated named pipe: WireGuardNT, IKEv2, OpenVPN, OpenConnect, Windows Firewall kill switch) and `OpsVPN.App` (WPF app with the Android app's features, 16 languages). Security design: `clients/windows/README.md`.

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

`opsvpn-enable-api.sh` also prints a **panel URL and token** at the end (kept across re-runs; rotate with `ROTATE_PANEL_TOKEN=1`). To accept panel requests only from the panel server, set `PANEL_ALLOWED_IPS=<panel IP>` when running it.

To update the agent later on a node (keeps its settings and token, rolls back automatically if the new version does not start):

```bash
curl -fsSL https://raw.githubusercontent.com/rezamirmhrabi/opsvpn/main/server/opsvpn-node-update.sh | bash
```

### 2. Admin panel (separate server, e.g. `opsvpn.live`)
Point the domain's DNS at the panel server, then on that server:
```bash
git clone <repo> /root/opsvpn-src && cd /root/opsvpn-src
DOMAIN=opsvpn.live EMAIL=admin@example.com bash panel/install.sh
```
- Installs Node 20 + Caddy (automatic HTTPS), runs the panel as the `opsvpn-panel` systemd service on `127.0.0.1:8080`, data in `/var/lib/opsvpn-panel`.
- Prints the first admin password once. Log in, change it, and enable 2FA in **Settings**.
- **Servers → Add server**: paste the URL (`https://<node-domain>:9444`) and token printed by `opsvpn-enable-api.sh`. Then **Publish list for apps** so every node serves the full location list.
- Users are created with the same username/password on all selected servers; disable, expiry, device limit, kick and delete act on every server.
- **App sign-up** (Settings → App sign-up): turn on self sign-up from the apps, set the free-trial days and device limit. New accounts are created on every server with the same password. The public app API lives at `https://<panel>/api/app/v1/` (`config`, `signup`, `auth/google`, `auth/apple`, `auth/apple/start` + `callback`, `auth/exchange`, `account/delete`); ID tokens are verified against Google/Apple keys, and every sign-up is in the activity log.
  - *Google:* in Google Cloud Console create an OAuth **Web** client and an **Android** client (package `com.opsvpn.android` + the SHA-1 of your signing key). Paste the Web client ID first in "Google OAuth client IDs" (the app uses it as `serverClientId`).
  - *Apple:* create a **Services ID** (e.g. `live.opsvpn.signin`) with Sign in with Apple, domain `opsvpn.live` and the return URL shown in the card (`https://opsvpn.live/api/app/v1/auth/apple/callback`). Put the Services ID first, plus the iOS bundle ID. Android uses the web flow and returns via `opsvpn://auth`.
  - Until IDs are filled in, the Google/Apple buttons in the app show "not available yet"; username sign-up works as soon as sign-up is on.
- Reset an admin password: `opsvpn-panel-admin <user> [password]`. Update: `git pull && bash panel/install.sh` (data is kept).
- Development: `cd panel && npm ci && npm run build && DATA_DIR=./data COOKIE_SECURE=0 node dist/server/main.js create-admin admin && DATA_DIR=./data COOKIE_SECURE=0 npm start`.

### 3. Landing page (separate domain/server)
```bash
DOMAIN=opsvpn.com EMAIL=admin@example.com WWW=1 bash landing/install.sh
```
Plans, prices, links and app downloads are managed in the panel (**Website & plans**); `landing/src/config.ts` only holds fallbacks used when the panel is unreachable. Re-run to publish code changes. It can share a server with the panel: each installer writes its own Caddy site under `/etc/caddy/sites/`.

### 4. Run Central Control Plane (`backend/`, optional)
```bash
cd backend
cp .env.example .env   # fill JWT_SECRET, JWT_REFRESH_SECRET, ADMIN_API_KEY, POSTGRES_PASSWORD (openssl rand -hex 32)
docker compose up -d
npm ci && npm run build && set -a && . ./.env && set +a && npm start
```
The API refuses to start while any secret is missing or still a placeholder.

### 5. Build Clients
- **Android:** Open `clients/android/` in Android Studio (JDK 17, Android SDK 36), or `gradle assembleDebug`. `PANEL_API_URL` (sign-up, Google/Apple) and `API_BASE_URL` (node API) are in `app/build.gradle.kts`. WireGuard and IKEv2 work out of the box; bundle `libovpn3.so` (`openvpn3` AAR) and `libopenconnect-jni.so` in `app/src/main/jniLibs/` to activate OpenVPN and Cisco AnyConnect natively.
- **iOS:** Run `xcodegen generate` inside `clients/ios/` (requires Xcode + Apple Developer NetworkExtension & App Groups provisioning profile). WireGuard (`WireGuardKit`) and native IKEv2 work out of the box; link `OpenVPNAdapter` and `libopenconnect.xcframework` for OpenVPN / AnyConnect extensions.
- **macOS:** On a Mac (Xcode command-line tools) run once `brew install wireguard-tools wireguard-go bash openvpn openconnect dylibbundler`, then `bash clients/macos/build-pkg.sh`. The tools are copied into the app with their libraries (`dylibbundler`) and the `.pkg` installs them to `/Library/Application Support/OpsVPN/bin` together with the helper `/Library/PrivilegedHelperTools/com.opsvpn.helper` and `/etc/sudoers.d/com.opsvpn` — users don't install anything else and are not asked for their password on connect. Binaries match the build Mac's CPU (build on Apple Silicon for M-series Macs). IKEv2 needs a one-time approval of the profile in System Settings → Privacy & Security → Profiles (Apple doesn't allow silent installs); the app guides the user and connects automatically after approval. WireGuard is the recommended protocol.
- **Browser extensions:** `cd clients/browser-extension && node build.mjs` → `dist/opsvpn-chrome-<ver>.zip` (Chrome Web Store / `chrome://extensions` → Developer mode → Load unpacked `dist/chrome`) and `dist/opsvpn-firefox-<ver>.xpi` (sign on addons.mozilla.org for permanent install; `about:debugging` → Load Temporary Add-on for testing). URLs live in `src/config.js`. Safari has no proxy API for web extensions, so Safari is protected by the macOS app (system-wide) instead.
- **Windows:** `cd clients/windows && ./build.sh` (tests + `dist/OpsVPN-Windows-<ver>.zip`; install with `install.ps1` inside it), or `iscc installer\OpsVPN.iss` on Windows for a setup.exe. VPN programs and where they are looked for: `clients/windows/README.md`.
