import Foundation

enum Config {
    private static func url(_ key: String, _ fallback: String) -> URL {
        URL(string: (Bundle.main.object(forInfoDictionaryKey: key) as? String) ?? fallback) ?? URL(string: fallback)!
    }
    static let apiBase = url("OPSVPN_API_BASE_URL", "https://opsvpn.tech:9444/api/v1/")
    static let panelBase = url("OPSVPN_PANEL_API_URL", "https://opsvpn.live/api/app/v1/")
    static let website = url("OPSVPN_WEBSITE_URL", "https://opsvpn.live")
    /// The node agent's API / proxy port: every node answers here (used for the ping).
    static let nodePort: UInt16 = 9444
}

/// An API failure with a message the user can read.
struct APIError: LocalizedError {
    let status: Int
    let message: String
    var errorDescription: String? { message }

    static func from(status: Int, data: Data) -> APIError {
        if let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let m = obj["message"] as? String, !m.isEmpty {
            return APIError(status: status, message: m)
        }
        switch status {
        case 401: return APIError(status: status, message: T("err_wrong_credentials"))
        case 429: return APIError(status: status, message: T("err_too_many"))
        default: return APIError(status: status, message: T("err_server", status))
        }
    }

    static func readable(_ error: Error) -> String {
        if let e = error as? APIError { return e.message }
        if error is URLError { return T("err_no_connection") }
        if error is DecodingError { return T("err_generic") }
        return error.localizedDescription
    }
}

/// Sent when the server refuses to refresh the session (signed out, or this device was removed).
extension Notification.Name {
    static let opsSessionEnded = Notification.Name("opsSessionEnded")
}

/// Node API (sign-in, servers, WireGuard, profiles, devices) and panel API (sign-up, social
/// sign-in, delete account). An expired access token is refreshed once, for all callers at once.
actor API {
    static let shared = API()

    private let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 20
        c.waitsForConnectivity = false
        return URLSession(configuration: c)
    }()
    private var refreshing: Task<Bool, Never>?
    private let storage = Storage.shared

    // MARK: Node API

    func login(_ username: String, _ password: String) async throws -> LoginResponse {
        try await node("auth/login", method: "POST", body: LoginRequest(
            username: username, password: password, deviceId: storage.deviceId, deviceName: Device.name), auth: false)
    }

    func me() async throws -> MeResponse { try await node("auth/me") }
    func servers() async throws -> [ServerNode] { try await node("servers") }
    func devices() async throws -> DevicesResponse { try await node("devices") }
    func removeDevice(_ id: String) async throws {
        let _: Empty = try await node("devices/\(id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id)", method: "DELETE")
    }

    func registerWireGuard(serverId: String, publicKey: String) async throws -> WireGuardPeerConfig {
        try await node("devices/wireguard/register", method: "POST", body: WireGuardRegisterRequest(
            serverId: serverId, deviceId: storage.deviceId, deviceName: Device.name, publicKey: publicKey))
    }

    func ikev2Profile(serverId: String) async throws -> Ikev2ProfileResponse {
        try await node("servers/\(serverId)/profiles/ikev2")
    }

    // MARK: Panel API

    func config() async throws -> AppConfig { try await panel("config") }
    func signup(_ username: String, _ password: String) async throws -> AppCredentials {
        try await panel("signup", body: SignupRequest(username: username, password: password))
    }
    func apple(idToken: String) async throws -> AppCredentials { try await panel("auth/apple", body: IdTokenRequest(idToken: idToken)) }
    func exchange(code: String) async throws -> AppCredentials { try await panel("auth/exchange", body: CodeRequest(code: code)) }
    func deleteAccount(username: String, password: String) async throws {
        let _: Empty = try await panel("account/delete", body: DeleteAccountRequest(username: username, password: password))
    }

    // MARK: Plumbing

    private func panel<T: Decodable>(_ path: String, body: Encodable? = nil) async throws -> T {
        var req = URLRequest(url: Config.panelBase.appendingPathComponent(path))
        req.httpMethod = body == nil ? "GET" : "POST"
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try JSONEncoder().encode(AnyEncodable(body))
        }
        let (data, res) = try await session.data(for: req)
        let status = (res as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else { throw APIError.from(status: status, data: data) }
        return try decode(data)
    }

    private func node<T: Decodable>(_ path: String, method: String = "GET", body: Encodable? = nil, auth: Bool = true) async throws -> T {
        let (data, status) = try await send(path, method: method, body: body, auth: auth)
        if status == 401 && auth {
            guard await refresh() else {
                throw APIError(status: 401, message: T("err_not_signed_in"))
            }
            let (data2, status2) = try await send(path, method: method, body: body, auth: true)
            guard (200..<300).contains(status2) else { throw APIError.from(status: status2, data: data2) }
            return try decode(data2)
        }
        guard (200..<300).contains(status) else { throw APIError.from(status: status, data: data) }
        return try decode(data)
    }

    private func send(_ path: String, method: String, body: Encodable?, auth: Bool) async throws -> (Data, Int) {
        var req = URLRequest(url: Config.apiBase.appendingPathComponent(path))
        req.httpMethod = method
        if auth, let token = storage.accessToken { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try JSONEncoder().encode(AnyEncodable(body))
        }
        let (data, res) = try await session.data(for: req)
        return (data, (res as? HTTPURLResponse)?.statusCode ?? 0)
    }

    private func decode<T: Decodable>(_ data: Data) throws -> T {
        if T.self == Empty.self, let e = Empty() as? T { return e }
        return try JSONDecoder().decode(T.self, from: data)
    }

    /// One refresh at a time; true when a new access token was stored.
    private func refresh() async -> Bool {
        if let refreshing { return await refreshing.value }
        let task = Task<Bool, Never> { await doRefresh() }
        refreshing = task
        let ok = await task.value
        refreshing = nil
        return ok
    }

    private func doRefresh() async -> Bool {
        guard let rt = storage.refreshToken else { return false }
        do {
            let (data, status) = try await send("auth/refresh", method: "POST", body: RefreshRequest(refreshToken: rt), auth: false)
            if (200..<300).contains(status), let r = try? JSONDecoder().decode(LoginResponse.self, from: data) {
                storage.accessToken = r.accessToken
                storage.refreshToken = r.refreshToken
                storage.username = r.user.username
                storage.vpnPassword = r.user.vpnPassword
                return true
            }
            if status == 401 {
                let removed = String(data: data, encoding: .utf8)?.contains("\"device_removed\"") == true
                if removed { storage.resetDeviceId() }
                storage.clearAuth()
                await MainActor.run {
                    NotificationCenter.default.post(name: .opsSessionEnded, object: nil, userInfo: ["removed": removed])
                }
            }
        } catch {}
        return false
    }
}

private struct AnyEncodable: Encodable {
    let value: Encodable
    init(_ value: Encodable) { self.value = value }
    func encode(to encoder: Encoder) throws { try value.encode(to: encoder) }
}

enum Device {
    /// The name shown in the account's device list, e.g. "iPhone (iPhone15,2)"; iOS hides the user's own name.
    static let name: String = {
        var info = utsname()
        uname(&info)
        let machine = withUnsafeBytes(of: &info.machine) { raw in
            String(decoding: raw.prefix(while: { $0 != 0 }), as: UTF8.self)
        }
        let family = machine.hasPrefix("iPad") ? "iPad" : "iPhone"
        return machine.hasPrefix("iPhone") || machine.hasPrefix("iPad") ? "\(family) (\(machine))" : family
    }()
}
