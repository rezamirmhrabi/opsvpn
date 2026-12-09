# Native VPN cores

`build-native.sh` cross-compiles, for `arm64-v8a` and `armeabi-v7a`:

| File (in `app/src/main/jniLibs/<abi>/`) | What | License |
|---|---|---|
| `libovpnexec.so` | OpenVPN 2.6 client built with `TARGET_ANDROID`, run as a child process and driven over its management socket (`OpenVpnEngine.kt`) | GPLv2 |
| `libopenconnect.so` | OpenConnect 9 (Cisco AnyConnect / ocserv) with its JNI glue (`OpenConnectEngine.kt`, `org.infradead.libopenconnect`) | LGPLv2.1 |

Both link OpenSSL 3.0 statically (Apache 2.0). The prebuilt files are committed so the
app builds without the NDK; rebuild them with:

```
ANDROID_HOME=/path/to/sdk bash clients/android/native/build-native.sh
```

Shipping the OpenVPN core makes the app subject to the GPLv2: the source of these
components (this script plus the upstream tarballs it downloads) must be offered
to users of the app.
