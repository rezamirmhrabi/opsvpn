#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"

SDK_PATH="$(xcrun --show-sdk-path)"
APP_BUNDLE="$DIR/dist/OpsVPN.app"
BUILD_TMP="$DIR/.build-universal"
MODULE_CACHE="$DIR/.swift-module-cache"
ARCH_MODE="${ARCH_MODE:-universal}" # "arm64", "x86_64", or "universal"

rm -rf "$APP_BUNDLE" "$BUILD_TMP"
mkdir -p "$APP_BUNDLE/Contents/MacOS" "$APP_BUNDLE/Contents/Resources/Drivers" "$BUILD_TMP" "$MODULE_CACHE"

compile_arch() {
  local arch="$1"
  local out_bin="$BUILD_TMP/OpsVPN-$arch"
  echo "==> Compiling OpsVPN for macOS ($arch)..."
  swiftc \
    -Onone \
    -whole-module-optimization \
    -j 1 \
    -parse-as-library \
    -module-cache-path "$MODULE_CACHE" \
    -target "${arch}-apple-macosx13.0" \
    -sdk "$SDK_PATH" \
    -framework SwiftUI \
    -framework AppKit \
    -framework CryptoKit \
    -framework Security \
    Sources/OpsVPN/Core/*.swift \
    Sources/OpsVPN/VPN/*.swift \
    Sources/OpsVPN/UI/*.swift \
    Sources/OpsVPN/*.swift \
    -o "$out_bin"
}

case "$ARCH_MODE" in
  arm64)
    compile_arch arm64
    cp "$BUILD_TMP/OpsVPN-arm64" "$APP_BUNDLE/Contents/MacOS/OpsVPN"
    ;;
  x86_64)
    compile_arch x86_64
    cp "$BUILD_TMP/OpsVPN-x86_64" "$APP_BUNDLE/Contents/MacOS/OpsVPN"
    ;;
  universal)
    compile_arch arm64
    compile_arch x86_64
    echo "==> Creating Universal binary (arm64 + x86_64)..."
    lipo -create "$BUILD_TMP/OpsVPN-arm64" "$BUILD_TMP/OpsVPN-x86_64" -output "$APP_BUNDLE/Contents/MacOS/OpsVPN"
    ;;
  *)
    echo "Unknown ARCH_MODE=$ARCH_MODE (use arm64 | x86_64 | universal)"
    exit 1
    ;;
esac

cp "$DIR/../browser-extension/src/icons/opsvpn-logo.svg" "$APP_BUNDLE/Contents/Resources/opsvpn-logo.svg"
if [[ -f "$DIR/Assets/AppIcon.icns" ]]; then
  cp "$DIR/Assets/AppIcon.icns" "$APP_BUNDLE/Contents/Resources/AppIcon.icns"
fi

# Privileged helper (installed by the pkg postinstall with a passwordless sudo rule)
cp "$DIR/helper/opsvpn-helper" "$APP_BUNDLE/Contents/Resources/opsvpn-helper"
chmod 755 "$APP_BUNDLE/Contents/Resources/opsvpn-helper"

# ------------------------------------------------------------------ Drivers
# The pkg must work on Macs WITHOUT Homebrew, so the VPN tools are bundled.
# 1) Anything you put in clients/macos/Drivers/ is copied as is.
# 2) Otherwise (BUNDLE_BREW=1, the default) the tools are taken from THIS
#    build Mac's Homebrew and made self-contained with dylibbundler:
#      brew install wireguard-tools wireguard-go bash openvpn openconnect vpnc-scripts dylibbundler
#    Binaries match the build Mac's CPU (Apple Silicon build → arm64 pkg).
DRV="$APP_BUNDLE/Contents/Resources/Drivers"
if [[ -d "$DIR/Drivers" ]] && [[ -n "$(ls -A "$DIR/Drivers" 2>/dev/null || true)" ]]; then
  cp -R "$DIR/Drivers/"* "$DRV/"
elif [[ "${BUNDLE_BREW:-1}" == "1" ]] && command -v brew >/dev/null 2>&1; then
  BREW_PREFIX="$(brew --prefix)"
  echo "==> Bundling VPN tools from Homebrew ($BREW_PREFIX)"
  command -v dylibbundler >/dev/null 2>&1 || brew install dylibbundler
  missing=()
  for tool in wg wg-quick wireguard-go bash openvpn openconnect; do
    src=""
    for d in "$BREW_PREFIX/bin" "$BREW_PREFIX/sbin"; do
      [[ -x "$d/$tool" ]] && src="$(readlink -f "$d/$tool" 2>/dev/null || echo "$d/$tool")" && break
    done
    if [[ -z "$src" ]]; then missing+=("$tool"); continue; fi
    cp "$src" "$DRV/$tool"
    chmod 755 "$DRV/$tool"
  done
  for vs in "$BREW_PREFIX/etc/vpnc/vpnc-script" "$BREW_PREFIX/etc/vpnc-script"; do
    [[ -f "$vs" ]] && cp "$vs" "$DRV/vpnc-script" && chmod 755 "$DRV/vpnc-script" && break
  done
  # Copy each Mach-O's Homebrew libraries into Drivers/lib and point it there.
  mkdir -p "$DRV/lib"
  for f in "$DRV"/*; do
    [[ -f "$f" ]] || continue
    if file "$f" | grep -q "Mach-O"; then
      dylibbundler -of -b -x "$f" -d "$DRV/lib" -p "@executable_path/lib/" >/dev/null
    fi
  done
  # Modified binaries must be re-signed or Apple Silicon refuses to run them.
  find "$DRV" -type f \( -perm -u+x -o -name '*.dylib' \) -exec codesign --force --sign - {} \; >/dev/null 2>&1 || true
  if (( ${#missing[@]} )); then
    echo "WARNING: not bundled (brew install them and rebuild): ${missing[*]}"
  fi
  echo "==> Bundled: $(ls "$DRV" | tr '\n' ' ')"
else
  echo "WARNING: no VPN tools bundled (no clients/macos/Drivers and no Homebrew). Only IKEv2 will work out of the box."
fi
chmod +x "$DRV/"* 2>/dev/null || true

cat > "$APP_BUNDLE/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleDevelopmentRegion</key>
    <string>en</string>
    <key>CFBundleExecutable</key>
    <string>OpsVPN</string>
    <key>CFBundleIdentifier</key>
    <string>com.opsvpn.macos</string>
    <key>CFBundleInfoDictionaryVersion</key>
    <string>6.0</string>
    <key>CFBundleName</key>
    <string>OpsVPN</string>
    <key>CFBundleDisplayName</key>
    <string>OpsVPN</string>
    <key>CFBundleIconFile</key>
    <string>AppIcon</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleShortVersionString</key>
    <string>1.1.0</string>
    <key>CFBundleVersion</key>
    <string>1</string>
    <key>LSMinimumSystemVersion</key>
    <string>13.0</string>
    <key>NSHighResolutionCapable</key>
    <true/>
</dict>
</plist>
EOF

codesign --force --deep --sign - "$APP_BUNDLE" >/dev/null 2>&1 || true

echo "==> Built: $APP_BUNDLE"
lipo -info "$APP_BUNDLE/Contents/MacOS/OpsVPN"
