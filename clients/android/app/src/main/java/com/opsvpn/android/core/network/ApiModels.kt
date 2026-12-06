package com.opsvpn.android.core.network

import kotlinx.serialization.Serializable

@Serializable
data class LoginRequest(
    val username: String,
    val password: String
)

@Serializable
data class LoginUser(
    val id: String,
    val username: String,
    val maxDevices: Int,
    val vpnPassword: String
)

@Serializable
data class RefreshRequest(
    val refreshToken: String
)

@Serializable
data class LoginResponse(
    val accessToken: String,
    val refreshToken: String,
    val expiresAt: String? = null,
    val user: LoginUser
)

@Serializable
data class ServerEndpoints(
    val wireguard: WgEndpointInfo? = null,
    val ikev2: Ikev2EndpointInfo? = null,
    val openvpn: OpenVpnEndpointInfo? = null,
    val openconnect: OpenConnectEndpointInfo? = null
)

@Serializable
data class WgEndpointInfo(val port: Int)

@Serializable
data class Ikev2EndpointInfo(val remoteId: String, val ports: List<Int>)

@Serializable
data class OpenVpnEndpointInfo(val udpPort: Int, val tcpPort: Int)

@Serializable
data class OpenConnectEndpointInfo(val port: Int)

@Serializable
data class ServerNode(
    val id: String,
    val name: String,
    val countryCode: String,
    val city: String,
    val domain: String,
    val publicIp: String,
    val protocols: List<String>,
    val dns: String,
    val load: Int,
    val endpoints: ServerEndpoints
) {
    /** Converts ISO 3166-1 alpha-2 code (e.g. "US", "DE") into its Unicode flag icon. */
    val flagEmoji: String
        get() {
            val code = countryCode.trim().uppercase()
            if (code.length != 2 || code.any { it !in 'A'..'Z' }) return "🌐"
            val first = Character.codePointAt(code, 0) - 'A'.code + 0x1F1E6
            val second = Character.codePointAt(code, 1) - 'A'.code + 0x1F1E6
            return String(Character.toChars(first)) + String(Character.toChars(second))
        }
}

@Serializable
data class WireGuardRegisterRequest(
    val serverId: String,
    val deviceId: String,
    val deviceName: String,
    val platform: String = "android",
    val publicKey: String
)

@Serializable
data class WireGuardPeerConfig(
    val label: String,
    val assignedIp: String,
    val serverPublicKey: String,
    val presharedKey: String,
    val endpoint: String,
    val dns: String,
    val allowedIps: List<String>,
    val mtu: Int,
    val persistentKeepalive: Int
)

@Serializable
data class Ikev2ProfileResponse(
    val serverId: String,
    val serverAddress: String,
    val remoteId: String,
    val authMethod: String,
    val dns: String
)

@Serializable
data class OpenVpnProfileResponse(
    val transport: String,
    val port: Int,
    val dns: String,
    val ovpnProfile: String
)

@Serializable
data class OpenConnectProfileResponse(
    val serverId: String,
    val serverUrl: String,
    val port: Int,
    val protocol: String,
    val dns: String
)
