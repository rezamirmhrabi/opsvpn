package com.opsvpn.android.core.network

import kotlinx.serialization.Serializable

@Serializable
data class LoginRequest(
    val username: String,
    val password: String,
    val deviceId: String? = null,
    val deviceName: String? = null,
    val platform: String = "android"
)

@Serializable
data class AccountDevice(
    val deviceId: String,
    val name: String = "",
    val platform: String = "",
    val createdAt: String = "",
    val lastSeen: String = "",
    val current: Boolean = false,
    val wireguard: Boolean = false
)

@Serializable
data class DevicesResponse(
    val devices: List<AccountDevice> = emptyList(),
    val maxDevices: Int = 0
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

@Serializable
data class MeResponse(
    val id: String,
    val username: String,
    val maxDevices: Int,
    val accountExpiresAt: String? = null,
    val createdAt: String? = null
)

// ------------------------------------------------------- panel (sign-up) API

@Serializable
data class AppConfig(
    val signupEnabled: Boolean = false,
    val trialDays: Int = 0,
    val google: GoogleConfig = GoogleConfig(),
    val apple: AppleConfig = AppleConfig()
)

@Serializable
data class GoogleConfig(val enabled: Boolean = false, val serverClientId: String? = null)

@Serializable
data class AppleConfig(val enabled: Boolean = false)

@Serializable
data class SignupRequest(val username: String, val password: String)

@Serializable
data class IdTokenRequest(val idToken: String)

@Serializable
data class CodeRequest(val code: String)

/** VPN credentials handed out by the panel; the app then signs in to the node API with them. */
@Serializable
data class AppCredentials(val username: String, val password: String, val created: Boolean = false)

@Serializable
data class DeleteAccountRequest(val username: String, val password: String)

@Serializable
data class OkResponse(val deleted: Boolean = false)
