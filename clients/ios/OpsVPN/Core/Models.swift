import Foundation

struct LoginRequest: Encodable {
    let username: String
    let password: String
}

struct LoginUser: Decodable {
    let id: String
    let username: String
    let maxDevices: Int
    let vpnPassword: String
}

struct RefreshRequest: Encodable {
    let refreshToken: String
}

struct LoginResponse: Decodable {
    let accessToken: String
    let refreshToken: String
    let expiresAt: String?
    let user: LoginUser
}

struct ServerNode: Decodable, Identifiable, Equatable {
    let id: String
    let name: String
    let countryCode: String
    let city: String
    let domain: String
    let publicIp: String
    let protocols: [String]
    let dns: String
    let load: Int

    /// Converts ISO 3166-1 alpha-2 code (e.g. "US", "DE") into its Unicode flag icon.
    var flagEmoji: String {
        let code = countryCode.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard code.count == 2 else { return "🌐" }
        var scalars = String.UnicodeScalarView()
        for scalar in code.unicodeScalars {
            guard scalar.value >= 65, scalar.value <= 90,
                  let flagScalar = UnicodeScalar(127397 + scalar.value) else {
                return "🌐"
            }
            scalars.append(flagScalar)
        }
        return String(scalars)
    }
}

struct WireGuardRegisterRequest: Encodable {
    let serverId: String
    let deviceId: String
    let deviceName: String
    let platform: String = "ios"
    let publicKey: String
}

struct WireGuardPeerConfig: Codable {
    let label: String
    let assignedIp: String
    let serverPublicKey: String
    let presharedKey: String
    let endpoint: String
    let dns: String
    let allowedIps: [String]
    let mtu: Int
    let persistentKeepalive: Int
}

struct SharedWireGuardTunnelConfig: Codable {
    let privateKeyBase64: String
    let peer: WireGuardPeerConfig
}

struct Ikev2ProfileResponse: Codable {
    let serverId: String
    let serverAddress: String
    let remoteId: String
    let authMethod: String
    let dns: String
}

struct OpenVpnProfileResponse: Codable {
    let transport: String
    let port: Int
    let dns: String
    let ovpnProfile: String
}

struct SharedOpenVpnTunnelConfig: Codable {
    let ovpnProfile: String
    let username: String
    let password: String
}

struct OpenConnectProfileResponse: Codable {
    let serverId: String
    let serverUrl: String
    let port: Int
    let protocolName: String?
    let dns: String

    enum CodingKeys: String, CodingKey {
        case serverId, serverUrl, port, dns
        case protocolName = "protocol"
    }
}

struct SharedOpenConnectTunnelConfig: Codable {
    let serverUrl: String
    let username: String
    let password: String
    let dns: String
}
