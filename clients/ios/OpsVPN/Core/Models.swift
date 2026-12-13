import Foundation

// MARK: - Node API (https://opsvpn.tech:9444/api/v1/)

struct LoginRequest: Encodable {
    let username: String
    let password: String
    let deviceId: String
    let deviceName: String
    let platform = "ios"
}

struct RefreshRequest: Encodable { let refreshToken: String }

struct LoginUser: Decodable {
    let id: String
    let username: String
    let maxDevices: Int
    let vpnPassword: String
}

struct LoginResponse: Decodable {
    let accessToken: String
    let refreshToken: String
    let expiresAt: String?
    let user: LoginUser
}

struct MeResponse: Decodable {
    let id: String
    let username: String
    let maxDevices: Int
    let accountExpiresAt: String?
    let createdAt: String?
}

struct ServerNode: Decodable, Identifiable, Hashable {
    let id: String
    let name: String
    let countryCode: String
    let city: String
    let domain: String
    let publicIp: String
    let protocols: [String]
    let load: Int

    enum CodingKeys: String, CodingKey { case id, name, countryCode, city, domain, publicIp, protocols, load }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = (try? c.decode(String.self, forKey: .name)) ?? ""
        countryCode = (try? c.decode(String.self, forKey: .countryCode)) ?? ""
        city = (try? c.decode(String.self, forKey: .city)) ?? ""
        domain = (try? c.decode(String.self, forKey: .domain)) ?? ""
        publicIp = (try? c.decode(String.self, forKey: .publicIp)) ?? ""
        protocols = (try? c.decode([String].self, forKey: .protocols)) ?? []
        load = (try? c.decode(Int.self, forKey: .load)) ?? 0
    }

    /// The host apps connect to: the domain if there is one, else the IP.
    var host: String { domain.isEmpty ? publicIp : domain }
    /// City, else name: never empty in the UI.
    var title: String { [city, name].first(where: { !$0.isEmpty }) ?? id }

    func supports(_ p: VPNProtocol) -> Bool { protocols.isEmpty || protocols.contains(p.rawValue) }
}

struct WireGuardRegisterRequest: Encodable {
    let serverId: String
    let deviceId: String
    let deviceName: String
    let platform = "ios"
    let publicKey: String
}

struct WireGuardPeerConfig: Decodable {
    let assignedIp: String
    let serverPublicKey: String
    let presharedKey: String?
    let endpoint: String
    let dns: String
    let allowedIps: [String]
    let mtu: Int?
    let persistentKeepalive: Int?
}

struct Ikev2ProfileResponse: Decodable {
    let serverAddress: String
    let remoteId: String
}

struct AccountDevice: Decodable, Identifiable, Hashable {
    let deviceId: String
    let name: String?
    let platform: String?
    let lastSeen: String?
    let current: Bool?
    var id: String { deviceId }
}

struct DevicesResponse: Decodable {
    let devices: [AccountDevice]
}

// MARK: - Panel API (https://opsvpn.live/api/app/v1/)

struct AppConfig: Decodable {
    var signupEnabled = false
    var passwordReset = false
    var trialDays = 0
    var google = Provider()
    var apple = Provider()

    struct Provider: Decodable { var enabled = false }

    init() {}
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        signupEnabled = (try? c.decode(Bool.self, forKey: .signupEnabled)) ?? false
        passwordReset = (try? c.decode(Bool.self, forKey: .passwordReset)) ?? false
        trialDays = (try? c.decode(Int.self, forKey: .trialDays)) ?? 0
        google = (try? c.decode(Provider.self, forKey: .google)) ?? Provider()
        apple = (try? c.decode(Provider.self, forKey: .apple)) ?? Provider()
    }
    enum CodingKeys: String, CodingKey { case signupEnabled, passwordReset, trialDays, google, apple }
}

struct SignupRequest: Encodable { let username: String; let password: String }
struct IdTokenRequest: Encodable { let idToken: String }
struct CodeRequest: Encodable { let code: String }
struct DeleteAccountRequest: Encodable { let username: String; let password: String }

/// VPN credentials handed out by the panel; the app then signs in to the node API with them.
struct AppCredentials: Decodable { let username: String; let password: String }

struct Empty: Decodable {}
