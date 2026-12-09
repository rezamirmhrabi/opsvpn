package com.opsvpn.android.vpn.engine

import android.os.Build
import com.opsvpn.android.R
import kotlinx.coroutines.flow.StateFlow

/** [tag] is a short translated label; [subtitle] the technical details (not translated). */
enum class VpnProtocol(val id: String, val displayName: String, val tag: Int, val subtitle: String) {
    WIREGUARD("wireguard", "WireGuard", R.string.proto_wg_tag, "Curve25519 • UDP 51820"),
    IKEV2("ikev2", "IKEv2 / IPsec", R.string.proto_ikev2_tag, "UDP 500/4500"),
    OPENVPN_UDP("openvpn_udp", "OpenVPN (UDP)", R.string.proto_ovpn_udp_tag, "UDP 1194 • TLS-crypt"),
    OPENVPN_TCP("openvpn_tcp", "OpenVPN (TCP)", R.string.proto_ovpn_tcp_tag, "TCP 8443"),
    OPENCONNECT("openconnect", "Cisco AnyConnect", R.string.proto_oc_tag, "TCP/UDP 443"),
}

/** Whether this build/device can actually run the protocol. */
val VpnProtocol.isAvailable: Boolean
    get() = when (this) {
        VpnProtocol.WIREGUARD -> true
        VpnProtocol.IKEV2 -> Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
        VpnProtocol.OPENVPN_UDP, VpnProtocol.OPENVPN_TCP, VpnProtocol.OPENCONNECT -> NativeCores.supported
    }

/** Why [isAvailable] is false, for the UI (string resource). */
val VpnProtocol.unavailableReason: Int
    get() = if (this == VpnProtocol.IKEV2) R.string.needs_android11 else R.string.not_supported_device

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
