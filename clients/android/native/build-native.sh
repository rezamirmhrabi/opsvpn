#!/usr/bin/env bash
# Cross-compiles the native VPN cores bundled in the Android app:
#   libovpnexec.so      OpenVPN 2.6 client (a PIE executable, run as a child
#                       process and driven over its management socket)
#   libopenconnect.so   OpenConnect (Cisco AnyConnect / ocserv) with its JNI glue
# Both link OpenSSL statically. Output goes to app/src/main/jniLibs/<abi>/.
#
# Requirements: Android NDK (ANDROID_NDK_HOME or $ANDROID_HOME/ndk/<ver>),
# make, autoconf/automake/libtool, pkg-config, perl, curl.
#
# Usage: bash clients/android/native/build-native.sh [abi...]
#        (default: arm64-v8a armeabi-v7a)
set -euo pipefail

OPENSSL_VER=3.0.15
OPENVPN_VER=2.6.12
OPENCONNECT_VER=9.12
LIBXML2_VER=2.12.9
API=26

HERE="$(cd "$(dirname "$0")" && pwd)"
APP="$HERE/../app"
WORK="${WORK:-$HERE/.build}"
SRC="$WORK/src"
JOBS="$(nproc 2>/dev/null || echo 4)"

NDK="${ANDROID_NDK_HOME:-}"
if [[ -z "$NDK" ]]; then
  NDK="$(ls -d "${ANDROID_HOME:-/opt/android-sdk}"/ndk/* 2>/dev/null | sort -V | tail -1)"
fi
[[ -d "$NDK" ]] || { echo "Android NDK not found (set ANDROID_NDK_HOME)"; exit 1; }
TC="$NDK/toolchains/llvm/prebuilt/linux-x86_64"
export ANDROID_NDK_ROOT="$NDK" ANDROID_NDK_HOME="$NDK"

ABIS=("$@"); [[ ${#ABIS[@]} -gt 0 ]] || ABIS=(arm64-v8a armeabi-v7a)

fetch() { # url
  local f="$SRC/$(basename "$1")"
  [[ -f "$f" ]] || curl -fsSL "$1" -o "$f"
  tar -C "$SRC" -xf "$f"
}

mkdir -p "$SRC"
fetch "https://www.openssl.org/source/openssl-$OPENSSL_VER.tar.gz"
fetch "https://swupdate.openvpn.org/community/releases/openvpn-$OPENVPN_VER.tar.gz"
fetch "https://www.infradead.org/openconnect/download/openconnect-$OPENCONNECT_VER.tar.gz"
fetch "https://download.gnome.org/sources/libxml2/${LIBXML2_VER%.*}/libxml2-$LIBXML2_VER.tar.xz"

for ABI in "${ABIS[@]}"; do
  case "$ABI" in
    arm64-v8a)   TRIPLE=aarch64-linux-android;   CCT=aarch64-linux-android$API;    OSSL=android-arm64 ;;
    armeabi-v7a) TRIPLE=arm-linux-androideabi;   CCT=armv7a-linux-androideabi$API; OSSL=android-arm ;;
    x86_64)      TRIPLE=x86_64-linux-android;    CCT=x86_64-linux-android$API;     OSSL=android-x86_64 ;;
    x86)         TRIPLE=i686-linux-android;      CCT=i686-linux-android$API;       OSSL=android-x86 ;;
    *) echo "unknown ABI $ABI"; exit 1 ;;
  esac
  echo "==> $ABI"
  P="$WORK/prefix-$ABI"; B="$WORK/build-$ABI"
  rm -rf "$B"; mkdir -p "$B" "$P"
  export PATH="$TC/bin:$PATH"
  export CC="$TC/bin/$CCT-clang" CXX="$TC/bin/$CCT-clang++" AR="$TC/bin/llvm-ar" \
         RANLIB="$TC/bin/llvm-ranlib" STRIP="$TC/bin/llvm-strip" LD="$TC/bin/ld.lld"
  export PKG_CONFIG_LIBDIR="$P/lib/pkgconfig" PKG_CONFIG_PATH=""
  CONF=(--host="$TRIPLE" --prefix="$P")

  # ---- OpenSSL (static) ----
  if [[ ! -f "$P/lib/libssl.a" ]]; then
    cp -a "$SRC/openssl-$OPENSSL_VER" "$B/openssl"
    ( cd "$B/openssl"
      PATH="$TC/bin:$PATH" CC=clang ./Configure "$OSSL" -D__ANDROID_API__=$API no-shared no-tests \
        no-engine no-dso no-ui-console --prefix="$P" --libdir=lib
      make -j"$JOBS" build_libs >/dev/null
      make install_dev >/dev/null )
  fi

  # ---- OpenVPN (executable) ----
  cp -a "$SRC/openvpn-$OPENVPN_VER" "$B/openvpn"
  ( cd "$B/openvpn"
    ./configure "${CONF[@]}" --disable-lzo --disable-lz4 --disable-plugins --disable-dco \
      --disable-plugin-auth-pam --disable-plugin-down-root --disable-unit-tests \
      --disable-debug --enable-small=no --disable-selinux --disable-systemd \
      --with-crypto-library=openssl \
      OPENSSL_CFLAGS="-I$P/include" OPENSSL_LIBS="-L$P/lib -lssl -lcrypto" \
      LIBCAPNG_CFLAGS=" " LIBCAPNG_LIBS=" " \
      CFLAGS="-O2 -DTARGET_ANDROID -fPIE" LDFLAGS="-pie" >/dev/null
    # No libcap-ng on Android (the process runs unprivileged anyway).
    # Android is its own target in OpenVPN (no Linux tun/netlink code paths).
    sed -i -e "/HAVE_LIBCAPNG/d" -e "/define TARGET_LINUX/d" -e "/define ENABLE_SITNL/d" -e "/define ENABLE_IPROUTE/d" -e "/define ENABLE_FEATURE_TUN_PERSIST/d" config.h
    make -j"$JOBS" -C src/compat >/dev/null
    make -j"$JOBS" -C src/openvpn >/dev/null )
  mkdir -p "$APP/src/main/jniLibs/$ABI"
  "$STRIP" -o "$APP/src/main/jniLibs/$ABI/libovpnexec.so" "$B/openvpn/src/openvpn/openvpn"

  # ---- libxml2 (static, for OpenConnect) ----
  if [[ ! -f "$P/lib/libxml2.a" ]]; then
    cp -a "$SRC/libxml2-$LIBXML2_VER" "$B/libxml2"
    ( cd "$B/libxml2"
      ./configure "${CONF[@]}" --disable-shared --enable-static --without-python --without-lzma \
        --without-zlib --without-iconv --without-icu --without-http --without-ftp --without-debug \
        --without-threads --without-modules CFLAGS="-O2 -fPIC" >/dev/null
      make -j"$JOBS" libxml2.la >/dev/null
      make install-libLTLIBRARIES install-pkgconfigDATA install-data >/dev/null 2>&1 || true
      mkdir -p "$P/include/libxml2/libxml" && cp include/libxml/*.h "$P/include/libxml2/libxml/" )
  fi

  # ---- OpenConnect (shared, with JNI) ----
  cp -a "$SRC/openconnect-$OPENCONNECT_VER" "$B/openconnect"
  ( cd "$B/openconnect"
    ./configure "${CONF[@]}" --enable-shared --disable-static --with-openssl --without-gnutls \
      --with-java="$TC/sysroot/usr/include" --enable-jni-standalone --disable-nls --without-libproxy --without-stoken \
      --without-libpcsclite --without-libpskc --without-gssapi --disable-docs --without-lz4 \
      --with-vpnc-script=/dev/null \
      SSL_CFLAGS="-I$P/include" SSL_LIBS="-L$P/lib -lssl -lcrypto" \
      LIBXML2_CFLAGS="-I$P/include/libxml2" LIBXML2_LIBS="-L$P/lib -lxml2" \
      ZLIB_CFLAGS=" " ZLIB_LIBS="-lz" \
      CFLAGS="-O2 -fPIC" LDFLAGS="-llog" >/dev/null
    make -j"$JOBS" libopenconnect.la >/dev/null )
  "$STRIP" -o "$APP/src/main/jniLibs/$ABI/libopenconnect.so" "$B/openconnect/.libs/libopenconnect.so"
  ls -la "$APP/src/main/jniLibs/$ABI"
done

# OpenConnect's Java binding (org.infradead.libopenconnect.LibOpenConnect)
mkdir -p "$APP/src/main/java/org/infradead/libopenconnect"
cp "$SRC/openconnect-$OPENCONNECT_VER/java/src/org/infradead/libopenconnect/LibOpenConnect.java" \
   "$APP/src/main/java/org/infradead/libopenconnect/"
echo "done"
