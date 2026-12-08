#!/usr/bin/env bash
# Builds OpsVPN for Windows (x64) into dist/: runs the tests, publishes the app and the
# service into one self-contained folder, and zips it with the installer scripts.
# Works on Windows (Git Bash) and Linux with the .NET 8 SDK.
set -euo pipefail
cd "$(dirname "$0")"
VERSION=$(grep -oP '(?<=<Version>)[^<]+' Directory.Build.props)
rm -rf dist && mkdir -p dist/app

dotnet test tests/OpsVPN.Tests -c Release --nologo -v q
for p in OpsVPN.App OpsVPN.Service; do
  dotnet publish "src/$p" -c Release -r win-x64 --self-contained true --nologo -v q \
    -p:EnableWindowsTargeting=true -p:DebugType=none -o dist/app
done
# Optional: VPN programs to ship with the app (see README: tools/openvpn, tools/openconnect).
[ -d tools ] && cp -r tools dist/app/

mkdir -p dist/pkg && cp -r dist/app dist/pkg/app && cp installer/install.ps1 installer/uninstall.ps1 dist/pkg/
(cd dist/pkg && zip -qr "../OpsVPN-Windows-$VERSION.zip" .)
rm -rf dist/pkg
echo "dist/OpsVPN-Windows-$VERSION.zip"
