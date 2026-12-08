# OpsVPN for Windows

Windows 10 (1809+) / 11, x64. Same features as the Android app: WireGuard, IKEv2,
OpenVPN UDP/TCP and Cisco AnyConnect (ocserv), kill switch, LAN bypass, server list
with ping, favorites and search, account page, sign-up, Google and Apple sign-in,
16 languages (with right-to-left Persian and Arabic), light/dark theme, tray icon,
launch at login, connect on launch, disconnection alerts.

## Layout

| Project | What it is |
| --- | --- |
| `src/OpsVPN.Core` | Shared code: API client, encrypted secret store, settings, validation, tunnel-config builders, kill-switch rules, IPC contracts. Plain `net8.0`, unit-tested on any OS. |
| `src/OpsVPN.Service` | Windows service (`OpsVPN`, LocalSystem). Runs the VPN engines and the kill switch. |
| `src/OpsVPN.App` | WPF app (`OpsVPN.exe`), runs as the normal user. |
| `tests/OpsVPN.Tests` | xUnit tests for everything security-relevant in Core. |
| `installer/` | `install.ps1` / `uninstall.ps1` (zip package) and `OpsVPN.iss` (Inno Setup `setup.exe`). |

Translations come from `clients/i18n` (`node clients/i18n/generate.mjs`); country flags from `clients/shared/flags`.

## Build

```
./build.sh            # tests + self-contained publish + dist/OpsVPN-Windows-<version>.zip
iscc installer\OpsVPN.iss   # optional, on Windows: dist\OpsVPN-Setup-<version>.exe
```

Install from the zip: extract, right-click `install.ps1` → *Run with PowerShell* (asks for admin).

### VPN programs

| Protocol | Uses | Where it is looked for |
| --- | --- | --- |
| WireGuard | WireGuard for Windows | `Program Files\WireGuard` (installer runs `winget install WireGuard.WireGuard`) |
| OpenVPN | `openvpn.exe` 2.6 | `tools\openvpn\` in the install folder, then `Program Files\OpenVPN\bin` (winget `OpenVPNTechnologies.OpenVPN`) |
| Cisco AnyConnect | `openconnect.exe` + `vpnc-script-win.js` | `tools\openconnect\`, then `Program Files\OpenConnect`, `Program Files\OpenConnect-GUI` |
| IKEv2 | built into Windows | — |

To ship OpenVPN/OpenConnect inside the package, put them in `clients/windows/tools/openvpn` and
`clients/windows/tools/openconnect` before `build.sh` (the folder is not committed).

## Security design

* **Two processes.** The app never runs as admin. Everything privileged happens in the
  service, which accepts only three requests over a named pipe: `STATUS`, `CONNECT`, `DISCONNECT`.
* **Who may talk to the service.** Pipe ACL: SYSTEM, Administrators and interactive users only
  (network logons denied). The first pipe instance is created with `FILE_FLAG_FIRST_PIPE_INSTANCE`
  (no name squatting). The client process must be `OpsVPN.exe` from the service's own install
  folder (Program Files) and, if the build is code-signed, carry the same signature. The app in
  turn refuses a pipe not owned by SYSTEM before it sends credentials.
* **No configs or scripts from outside run as SYSTEM.** `CONNECT` carries typed fields, each
  validated (host names, ids, keys, CIDRs, ports, credentials without quotes or control characters).
  WireGuard configs are built by the service (no `PostUp`/`PreUp`). OpenVPN profiles from the API go
  through a directive allow-list (no `up`, `down`, `plugin`, `script-security 2`, `management`,
  `log`, `config`, foreign `remote`…) and get `script-security 1` and `block-outside-dns`.
* **No command injection.** Programs start by absolute path with an argument list (no shell, no
  PATH lookup). PowerShell for IKEv2 gets an `-EncodedCommand` built from validated values.
* **Credentials never touch the disk in clear.** The app keeps tokens, the VPN password and the
  WireGuard private key encrypted with DPAPI (current user + app entropy). OpenVPN asks for the
  password over its management port (localhost, protected by a random one-time password);
  openconnect reads it from stdin. Tunnel files live in `%ProgramData%\OpsVPN`, which the service
  locks to SYSTEM/Administrators (and takes back if a user pre-created it or made it a junction).
* **Kill switch.** Windows Firewall *block* rules (they win over any program's *allow* rules):
  everything is blocked unless it comes from the tunnel address or goes to the VPN server
  (plus the LAN when LAN bypass is on, never LAN DNS). IPv6 is blocked. Rules are persistent, so a
  crash fails closed; the service clears them on disconnect and on start. When the kill switch is
  off, a DNS guard still blocks DNS outside the tunnel while connected.
* **Reconnects.** A dropped tunnel is reconnected with backoff while the kill switch stays on;
  servers are dialled by IP so reconnecting needs no DNS.
* **Network.** HTTPS only, certificate validation on, no redirects, no cookies, size limits; the
  server list from the API is sanitized before use.
* **Sign-in with Google/Apple** uses the system browser and a loopback redirect
  (`http://127.0.0.1:<port>/oauth/<random>`, RFC 8252); the panel only redirects to that exact shape.
