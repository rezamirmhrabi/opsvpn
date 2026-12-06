# OpsVPN Firefox Extension (`opsvpn.tech`)

Manifest V3 Firefox extension pre-configured for **`opsvpn.tech`** (primary node: **Germany - Frankfurt**, `DE`).
End users enter **only their username and password** (`opsvpn-user`), and the extension automatically updates the server list.

## Configured Ports on `opsvpn.tech`
| Service | Port | Protocol |
| --- | --- | --- |
| Firefox HTTPS Proxy | `9444` | TCP (TLS) |
| WireGuard | `51820` | UDP |
| IKEv2 / IPsec | `500`, `4500` | UDP + ESP |
| OpenVPN | `1194` (UDP) / `8443` (TCP) | UDP / TCP |
| Cisco AnyConnect (`ocserv`) | `443` | TCP / UDP |
| Node Agent (internal/backend) | `9443` | TCP |

## How Automatic Server List Updates Work
- **Central API (`https://api.opsvpn.tech/api/v1/servers`)**: Automatically polled on startup, every 15 minutes (`browser.alarms`), when opening the popup, and on Connect.
- **Standalone Single-VPS Fallback (`https://opsvpn.tech:9444/servers.json`)**: If you haven't deployed the NestJS control plane yet, `node-agent` serves `/servers.json` directly from `/etc/opsvpn/servers.json` (or defaults to `Germany - Frankfurt` on `opsvpn.tech`) over TLS with `opsvpn-user` authentication.

## Testing Locally in Firefox
1. On your Germany VPS, install with:
   ```bash
   ENABLE_IKEV2=1 ENABLE_WIREGUARD=1 ENABLE_OPENVPN=1 ENABLE_OCSERV=1 ENABLE_BROWSER_PROXY=1 \
     DOMAIN=opsvpn.tech EMAIL=admin@opsvpn.tech bash server/opsvpn-install.sh
   ```
2. Start `node-agent` on the VPS (`DOMAIN=opsvpn.tech`, `PROXY_PORT=9444`).
3. In Firefox, open `about:debugging#/runtime/this-firefox` -> **Load Temporary Add-on...** -> select `clients/firefox-extension/manifest.json`.
4. Enter only your `opsvpn-user` username & password and click **CONNECT**.
