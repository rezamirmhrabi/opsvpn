import Foundation

enum OpsAPIError: LocalizedError {
    case invalidURL
    case serverError(Int, String)

    var errorDescription: String? {
        switch self {
        case .invalidURL: return "Invalid API URL"
        case .serverError(let code, let msg): return "API Error \(code): \(msg)"
        }
    }
}

final class OpsAPIClient {
    static let shared = OpsAPIClient()

    private let baseURL: String
    private let session: URLSession

    private init() {
        self.baseURL = (Bundle.main.object(forInfoDictionaryKey: "OPSVPN_API_BASE_URL") as? String)
            ?? "https://opsvpn.tech:9444/api/v1"
        self.session = URLSession(configuration: .default)
    }

    private func request<T: Decodable>(
        _ path: String,
        method: String = "GET",
        body: Encodable? = nil,
        allowRefresh: Bool = true
    ) async throws -> T {
        guard let url = URL(string: "\(baseURL)\(path)") else {
            throw OpsAPIError.invalidURL
        }
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token = KeychainStore.shared.accessToken {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        if let body {
            req.httpBody = try JSONEncoder().encode(body)
        }

        let (data, response) = try await session.data(for: req)
        guard let http = response as? HTTPURLResponse else {
            throw OpsAPIError.serverError(0, "No HTTP response")
        }
        if http.statusCode == 401 && allowRefresh && !path.hasPrefix("/auth/"),
           let rt = KeychainStore.shared.refreshToken {
            if let refreshed: LoginResponse = try? await request(
                "/auth/refresh",
                method: "POST",
                body: RefreshRequest(refreshToken: rt),
                allowRefresh: false
            ) {
                KeychainStore.shared.accessToken = refreshed.accessToken
                KeychainStore.shared.refreshToken = refreshed.refreshToken
                KeychainStore.shared.sessionExpiresAt = refreshed.expiresAt
                KeychainStore.shared.username = refreshed.user.username
                KeychainStore.shared.vpnPassword = refreshed.user.vpnPassword
                return try await request(path, method: method, body: body, allowRefresh: false)
            }
        }
        guard (200..<300).contains(http.statusCode) else {
            let msg = String(data: data, encoding: .utf8) ?? HTTPURLResponse.localizedString(forStatusCode: http.statusCode)
            throw OpsAPIError.serverError(http.statusCode, msg)
        }
        return try JSONDecoder().decode(T.self, from: data)
    }

    func login(username: String, password: String) async throws -> LoginResponse {
        try await request("/auth/login", method: "POST", body: LoginRequest(username: username, password: password))
    }

    func fetchServers() async throws -> [ServerNode] {
        try await request("/servers")
    }

    func registerWireGuard(serverId: String, deviceId: String, deviceName: String, publicKey: String) async throws -> WireGuardPeerConfig {
        try await request(
            "/devices/wireguard/register",
            method: "POST",
            body: WireGuardRegisterRequest(
                serverId: serverId,
                deviceId: deviceId,
                deviceName: deviceName,
                publicKey: publicKey
            )
        )
    }

    func fetchIkev2Profile(serverId: String) async throws -> Ikev2ProfileResponse {
        try await request("/servers/\(serverId)/profiles/ikev2")
    }

    func fetchOpenVpnProfile(serverId: String, transport: String) async throws -> OpenVpnProfileResponse {
        try await request("/servers/\(serverId)/profiles/openvpn?transport=\(transport)")
    }

    func fetchOpenConnectProfile(serverId: String) async throws -> OpenConnectProfileResponse {
        try await request("/servers/\(serverId)/profiles/openconnect")
    }
}
