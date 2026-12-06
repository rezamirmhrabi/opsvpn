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

cp "$DIR/../firefox-extension/icons/opsvpn-logo.svg" "$APP_BUNDLE/Contents/Resources/opsvpn-logo.svg"
if [[ -f "$DIR/Assets/AppIcon.icns" ]]; then
  cp "$DIR/Assets/AppIcon.icns" "$APP_BUNDLE/Contents/Resources/AppIcon.icns"
fi

# Bundle any pre-placed protocol binaries from clients/macos/Drivers/
if [[ -d "$DIR/Drivers" ]] && [[ -n "$(ls -A "$DIR/Drivers" 2>/dev/null || true)" ]]; then
  cp -R "$DIR/Drivers/"* "$APP_BUNDLE/Contents/Resources/Drivers/"
  chmod +x "$APP_BUNDLE/Contents/Resources/Drivers/"* 2>/dev/null || true
fi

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
    <string>1.0.0</string>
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
