package com.opsvpn.android.vpn.engine

import android.content.Context
import android.content.Intent
import com.opsvpn.android.vpn.service.OpsPacketVpnService
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * Adapter hook for Cisco AnyConnect / ocserv (TCP/UDP 443, RADIUS auth).
 * Native integration point: bundle `libopenconnect.so` JNI wrapper in jniLibs.
 */
interface NativeOpenConnectBridge {
    fun isNativeLibraryLoaded(): Boolean
    fun connect(serverUrl: String, username: String, password: String, tunFd: Int): Boolean
    fun disconnect()
    fun getBytesInOut(): Pair<Long, Long>
}

object DefaultOpenConnectBridge : NativeOpenConnectBridge {
    private val loaded = runCatching {
        System.loadLibrary("openconnect-jni")
        true
    }.getOrDefault(false)

    override fun isNativeLibraryLoaded(): Boolean = loaded

    override fun connect(serverUrl: String, username: String, password: String, tunFd: Int): Boolean {
        if (!loaded) return false
        return nativeConnect(serverUrl, username, password, tunFd)
    }

    override fun disconnect() {
        if (loaded) nativeDisconnect()
    }

    override fun getBytesInOut(): Pair<Long, Long> =
        if (loaded) Pair(nativeGetRxBytes(), nativeGetTxBytes()) else Pair(0L, 0L)

    private external fun nativeConnect(url: String, user: String, pass: String, tunFd: Int): Boolean
    private external fun nativeDisconnect()
    private external fun nativeGetRxBytes(): Long
    private external fun nativeGetTxBytes(): Long
}

class OpenConnectEngine(
    private val context: Context,
    private val bridge: NativeOpenConnectBridge = DefaultOpenConnectBridge
) : VpnEngine {
    override val protocol = VpnProtocol.OPENCONNECT

    private val _state = MutableStateFlow<VpnState>(VpnState.Disconnected)
    override val state: StateFlow<VpnState> = _state

    private val _stats = MutableStateFlow(TrafficStats())
    override val stats: StateFlow<TrafficStats> = _stats

    override suspend fun connect(config: EngineConfig) {
        val cfg = config as? EngineConfig.OpenConnect
            ?: error("OpenConnectEngine requires EngineConfig.OpenConnect")

        _state.value = VpnState.Connecting(cfg.serverName, protocol)

        if (!bridge.isNativeLibraryLoaded()) {
            val msg = "OpenConnect native core (libopenconnect-jni.so) is not bundled in jniLibs yet. Use WireGuard or IKEv2, or build libopenconnect."
            _state.value = VpnState.Error(msg)
            throw IllegalStateException(msg)
        }

        val tunPfd = OpsPacketVpnService.openTun(
            context = context,
            sessionName = "OpsVPN-AnyConnect",
            addressCidr = "10.30.0.2/16",
            dnsIp = cfg.dns,
            excludedApps = cfg.excludedApps
        ) ?: throw IllegalStateException("Failed to establish VpnService TUN")

        val ok = bridge.connect(cfg.serverUrl, cfg.username, cfg.password, tunPfd.fd)
        if (!ok) {
            tunPfd.close()
            val msg = "ocserv / AnyConnect authentication failed"
            _state.value = VpnState.Error(msg)
            throw IllegalStateException(msg)
        }

        _state.value = VpnState.Connected(
            serverName = cfg.serverName,
            protocol = protocol,
            assignedIp = "10.30.x.x"
        )
    }

    override suspend fun disconnect() {
        bridge.disconnect()
        context.stopService(Intent(context, OpsPacketVpnService::class.java))
        _state.value = VpnState.Disconnected
        _stats.value = TrafficStats()
    }

    override suspend fun refreshStats() {
        if (_state.value !is VpnState.Connected) return
        val (rx, tx) = bridge.getBytesInOut()
        _stats.value = TrafficStats(rxBytes = rx, txBytes = tx)
    }
}
