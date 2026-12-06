import Foundation

enum OpsAPIError: LocalizedError {
    case invalidURL
    case unauthorized(String)
    case serverError(Int, String)

    var errorDescription: String? {
        switch self {
        case .invalidURL: return "Invalid API URL"
        case .unauthorized(let msg): return msg
        case .serverError(let code, let msg): return "API Error \(code): \(msg)"
        }
    }
}

final class OpsAPIClient {
    static let shared = OpsAPIClient()

    private let baseURL = "https://opsvpn.tech:9444/api/v1"
    private let session: URLSession
    private var refreshTask: Task<Bool, Never>?

    private init() {
        let cfg = URLSessionConfiguration.default
        cfg.timeoutIntervalForRequest = 15
        self.session = URLSession(configuration: cfg)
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
        if let token = SessionStore.shared.accessToken {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        if let body {
            req.httpBody = try JSONEncoder().encode(body)
        }

        let (data, response) = try await session.data(for: req)
        guard let http = response as? HTTPURLResponse else {
            throw OpsAPIError.serverError(0, "No HTTP response")
        }

        if http.statusCode == 401 {
            if allowRefresh && !path.hasPrefix("/auth/") {
                let refreshed = await refreshSessionIfPossible()
                if refreshed {
                    return try await request(path, method: method, body: body, allowRefresh: false)
                }
            }
            let msg = String(data: data, encoding: .utf8) ?? "Session expired"
            throw OpsAPIError.unauthorized(msg)
        }

        guard (200..<300).contains(http.statusCode) else {
            let msg = String(data: data, encoding: .utf8) ?? HTTPURLResponse.localizedString(forStatusCode: http.statusCode)
            throw OpsAPIError.serverError(http.statusCode, msg)
        }
        return try JSONDecoder().decode(T.self, from: data)
    }

    func login(username: String, password: String) async throws -> LoginResponse {
        let resp: LoginResponse = try await request(
            "/auth/login",
            method: "POST",
            body: LoginRequest(username: username, password: password),
            allowRefresh: false
        )
        SessionStore.shared.saveLoginResponse(resp)
        return resp
    }

    /// Deduplicated silent 30-day session refresh. Returns false only if server explicitly rejects refresh.
    func refreshSessionIfPossible() async -> Bool {
        if let ongoing = refreshTask {
            return await ongoing.value
        }
        let task = Task<Bool, Never> {
            defer { self.refreshTask = nil }
            guard let rt = SessionStore.shared.refreshToken, !rt.isEmpty else {
                return false
            }
            do {
                let resp: LoginResponse = try await request(
                    "/auth/refresh",
                    method: "POST",
                    body: RefreshRequest(refreshToken: rt),
                    allowRefresh: false
                )
                SessionStore.shared.saveLoginResponse(resp)
                return true
            } catch OpsAPIError.unauthorized {
                SessionStore.shared.clearAuth()
                NotificationCenter.default.post(name: .opsMacDidLogout, object: nil)
                return false
            } catch {
                // Network temporarily offline — keep local 30-day session intact
                return false
            }
        }
        refreshTask = task
        return await task.value
    }

    func fetchServers() async throws -> [ServerNode] {
        try await request("/servers")
    }

    func registerWireGuard(serverId: String, publicKey: String) async throws -> WireGuardPeerConfig {
        try await request(
            "/devices/wireguard/register",
            method: "POST",
            body: WireGuardRegisterRequest(
                serverId: serverId,
                deviceId: SessionStore.shared.getOrCreateDeviceId(),
                deviceName: Host.current().localizedName ?? "Mac",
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

extension Notification.Name {
    static let opsMacDidLogout = Notification.Name("opsMacDidLogout")
}
