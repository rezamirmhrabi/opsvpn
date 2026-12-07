#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"

APP_BUNDLE="${APP_BUNDLE:-$DIR/dist/OpsVPN.app}"

# 1. Build OpsVPN.app unless SKIP_APP_BUILD=1 and APP_BUNDLE already exists
if [[ "${SKIP_APP_BUILD:-0}" != "1" ]] || [[ ! -d "$APP_BUNDLE" ]]; then
  ARCH_MODE="${ARCH_MODE:-universal}" bash "$DIR/build-app.sh"
fi

STAGE_ROOT="$DIR/.pkg-root"
SCRIPTS_DIR="$DIR/installer-scripts"
COMPONENT_PLIST="$DIR/.component.plist"
COMPONENT_PKG="$DIR/.pkg-component.pkg"
FINAL_PKG="$DIR/dist/OpsVPN-AppleSilicon-Installer.pkg"

chmod +x "$SCRIPTS_DIR/postinstall"

rm -rf "$STAGE_ROOT" "$COMPONENT_PLIST" "$COMPONENT_PKG" "$FINAL_PKG"
mkdir -p "$STAGE_ROOT/Applications"
cp -R "$APP_BUNDLE" "$STAGE_ROOT/Applications/OpsVPN.app"

# Disable bundle relocation so macOS Installer ALWAYS installs to /Applications/OpsVPN.app
pkgbuild --analyze --root "$STAGE_ROOT" "$COMPONENT_PLIST"
python3 -c '
import plistlib
p = "'"$COMPONENT_PLIST"'"
with open(p, "rb") as f:
    data = plistlib.load(f)
for item in data:
    item["BundleIsRelocatable"] = False
with open(p, "wb") as f:
    plistlib.dump(data, f)
'

echo "==> Building component package (non-relocatable -> /Applications/OpsVPN.app)..."
pkgbuild \
  --root "$STAGE_ROOT" \
  --component-plist "$COMPONENT_PLIST" \
  --identifier "com.opsvpn.macos.pkg" \
  --version "1.1.0" \
  --install-location "/" \
  --scripts "$SCRIPTS_DIR" \
  "$COMPONENT_PKG"

DIST_XML="$DIR/.distribution.xml"
WELCOME_HTML="$DIR/.welcome.html"

cat > "$WELCOME_HTML" <<'HTML'
<!DOCTYPE html>
<html>
<body style="font-family:-apple-system,sans-serif; padding:16px;">
  <h2>OpsVPN for macOS (Apple Silicon &amp; Universal)</h2>
  <p>This installer sets up <strong>OpsVPN</strong> in <code>/Applications/OpsVPN.app</code> and configures protocol support for:</p>
  <ul>
    <li><strong>WireGuard</strong> (UDP 51820)</li>
    <li><strong>IKEv2 / IPsec</strong> (Native macOS)</li>
    <li><strong>OpenVPN</strong> (UDP 1194 / TCP 8443)</li>
    <li><strong>Cisco AnyConnect</strong> (TCP/UDP 443)</li>
  </ul>
  <p>Log in once with your OpsVPN credentials for a <strong>30-day session</strong>.</p>
</body>
</html>
HTML

cat > "$DIST_XML" <<EOF
<?xml version="1.0" encoding="utf-8"?>
<installer-gui-script minSpecVersion="2">
    <title>OpsVPN</title>
    <welcome file=".welcome.html" mime-type="text/html"/>
    <options customize="never" require-scripts="false" hostArchitectures="arm64,x86_64"/>
    <choices-outline>
        <line choice="default">
            <line choice="com.opsvpn.macos.pkg"/>
        </line>
    </choices-outline>
    <choice id="default"/>
    <choice id="com.opsvpn.macos.pkg" visible="false">
        <pkg-ref id="com.opsvpn.macos.pkg"/>
    </choice>
    <pkg-ref id="com.opsvpn.macos.pkg" version="1.1.0" onConclusion="none">.pkg-component.pkg</pkg-ref>
</installer-gui-script>
EOF

echo "==> Wrapping installer with productbuild..."
productbuild \
  --distribution "$DIST_XML" \
  --resources "$DIR" \
  --package-path "$DIR" \
  "$FINAL_PKG"

rm -rf "$STAGE_ROOT" "$COMPONENT_PLIST" "$COMPONENT_PKG" "$DIST_XML" "$WELCOME_HTML"

echo "==> Created Installer: $FINAL_PKG"
ls -lh "$FINAL_PKG"
