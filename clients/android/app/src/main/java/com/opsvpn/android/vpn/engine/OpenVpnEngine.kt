package com.opsvpn.android.vpn.engine

import android.content.Context
import android.content.Intent
import com.opsvpn.android.vpn.service.OpsPacketVpnService
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * Adapter hook for OpenVPN (UDP 1194 / TCP 8443).
 * Embeds the downloaded .ovpn profile (CA + tls-crypt) and supplies RADIUS username/password.
 *
 * Native integration point:
 *   Link `openvpn3` C++ client AAR (or `ics-openvpn` module) and implement [NativeOpenVpnBridge.start].
 */
interface NativeOpenVpnBridge {
    fun isNativeLibraryLoaded(): Boolean
    fun start(ovpnConfig: String, username: String, password: String, tunFd: Int): Boolean
    fun stop()
    fun getBytesInOut(): Pair<Long, Long>
}

object DefaultOpenVpnBridge : NativeOpenVpnBridge {
    private val loaded = runCatching {
        System.loadLibrary("ovpn3")
        true
    }.getOrDefault(false)

    override fun isNativeLibraryLoaded(): Boolean = loaded

    override fun start(ovpnConfig: String, username: String, password: String, tunFd: Int): Boolean {
        if (!loaded) return false
        return nativeStart(ovpnConfig, username, password, tunFd)
    }

    override fun stop() {
        if (loaded) nativeStop()
    }

    override fun getBytesInOut(): Pair<Long, Long> =
        if (loaded) Pair(nativeGetRxBytes(), nativeGetTxBytes()) else Pair(0L, 0L)

    private external fun nativeStart(ovpn: String, user: String, pass: String, tunFd: Int): Boolean
    private external fun nativeStop()
    private external fun nativeGetRxBytes(): Long
    private external fun nativeGetTxBytes(): Long
}

class OpenVpnEngine(
    private val context: Context,
    override val protocol: VpnProtocol,
    private val bridge: NativeOpenVpnBridge = DefaultOpenVpnBridge
) : VpnEngine {

    private val _state = MutableStateFlow<VpnState>(VpnState.Disconnected)
    override val state: StateFlow<VpnState> = _state

    private val _stats = MutableStateFlow(TrafficStats())
    override val stats: StateFlow<TrafficStats> = _stats

    override suspend fun connect(config: EngineConfig) {
        val cfg = config as? EngineConfig.OpenVpn
            ?: error("OpenVpnEngine requires EngineConfig.OpenVpn")

        _state.value = VpnState.Connecting(cfg.serverName, protocol)

        if (!bridge.isNativeLibraryLoaded()) {
            val msg = "OpenVPN native core (libovpn3.so) is not bundled in jniLibs yet. Use WireGuard or IKEv2, or build openvpn3 AAR."
            _state.value = VpnState.Error(msg)
            throw IllegalStateException(msg)
        }

        val tunPfd = OpsPacketVpnService.openTun(
            context = context,
            sessionName = "OpsVPN-${cfg.protocol.id}",
            addressCidr = if (cfg.protocol == VpnProtocol.OPENVPN_TCP) "10.21.0.2/16" else "10.20.0.2/16",
            dnsIp = "10.99.0.1",
            excludedApps = cfg.excludedApps
        ) ?: run {
            val msg = "Failed to establish Android VpnService TUN interface"
            _state.value = VpnState.Error(msg)
            throw IllegalStateException(msg)
        }

        val started = bridge.start(cfg.ovpnProfile, cfg.username, cfg.password, tunPfd.fd)
        if (!started) {
            tunPfd.close()
            val msg = "OpenVPN handshake failed"
            _state.value = VpnState.Error(msg)
            throw IllegalStateException(msg)
        }

        _state.value = VpnState.Connected(
            serverName = cfg.serverName,
            protocol = protocol,
            assignedIp = if (cfg.protocol == VpnProtocol.OPENVPN_TCP) "10.21.x.x" else "10.20.x.x"
        )
    }

    override suspend fun disconnect() {
        bridge.stop()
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
