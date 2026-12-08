package com.opsvpn.android.vpn.engine

import android.os.Build
import kotlinx.coroutines.flow.StateFlow

enum class VpnProtocol(val id: String, val displayName: String, val subtitle: String) {
    WIREGUARD("wireguard", "WireGuard", "Fastest • Curve25519 • UDP 51820"),
    IKEV2("ikev2", "IKEv2 / IPsec", "Native OS • Android 11+ • UDP 500/4500"),
    OPENVPN_UDP("openvpn_udp", "OpenVPN (UDP)", "Balanced • UDP 1194 • TLS-crypt"),
    OPENVPN_TCP("openvpn_tcp", "OpenVPN (TCP)", "Firewall bypass • TCP 8443"),
    OPENCONNECT("openconnect", "Cisco AnyConnect", "ocserv compatible • TCP/UDP 443")
}

/** Whether this build/device can actually run the protocol. */
val VpnProtocol.isAvailable: Boolean
    get() = when (this) {
        VpnProtocol.WIREGUARD -> true
        VpnProtocol.IKEV2 -> Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
        VpnProtocol.OPENVPN_UDP, VpnProtocol.OPENVPN_TCP -> DefaultOpenVpnBridge.isNativeLibraryLoaded()
        VpnProtocol.OPENCONNECT -> DefaultOpenConnectBridge.isNativeLibraryLoaded()
    }

/** Why [isAvailable] is false, for the UI. */
val VpnProtocol.unavailableReason: String
    get() = if (this == VpnProtocol.IKEV2) "Needs Android 11+" else "Coming soon on Android"

sealed class VpnState {
    data object Disconnected : VpnState()
    data class Connecting(val serverName: String, val protocol: VpnProtocol) : VpnState()
    data class Connected(
        val serverName: String,
        val protocol: VpnProtocol,
        val assignedIp: String,
        val connectedAtMillis: Long = System.currentTimeMillis()
    ) : VpnState()
    data class Error(val message: String) : VpnState()
}

data class TrafficStats(
    val rxBytes: Long = 0L,
    val txBytes: Long = 0L,
    val rxBytesPerSec: Long = 0L,
    val txBytesPerSec: Long = 0L
)

sealed class EngineConfig {
    data class WireGuard(
        val serverName: String,
        val privateKeyBase64: String,
        val assignedIp: String,
        val serverPublicKey: String,
        val presharedKey: String,
        val endpoint: String,
        val dns: String,
        val allowedIps: List<String>,
        val mtu: Int,
        val persistentKeepalive: Int,
        val excludedApps: Set<String>
    ) : EngineConfig()

    data class Ikev2(
        val serverName: String,
        val serverAddress: String,
        val remoteId: String,
        val username: String,
        val password: String,
        val excludedApps: Set<String>
    ) : EngineConfig()

    data class OpenVpn(
        val serverName: String,
        val protocol: VpnProtocol,
        val ovpnProfile: String,
        val username: String,
        val password: String,
        val excludedApps: Set<String>
    ) : EngineConfig()

    data class OpenConnect(
        val serverName: String,
        val serverUrl: String,
        val username: String,
        val password: String,
        val dns: String,
        val excludedApps: Set<String>
    ) : EngineConfig()
}

interface VpnEngine {
    val protocol: VpnProtocol
    val state: StateFlow<VpnState>
    val stats: StateFlow<TrafficStats>
    suspend fun connect(config: EngineConfig)
    suspend fun disconnect()
    suspend fun refreshStats()
}
