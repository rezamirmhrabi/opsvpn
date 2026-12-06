import CryptoKit
import Foundation
import Security

final class SessionStore {
    static let shared = SessionStore()

    private let service = "com.opsvpn.macos.session"
    private let defaults = UserDefaults.standard
    private let isoFormatter = ISO8601DateFormatter()

    private init() {
        isoFormatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    }

    private func setKeychain(_ value: String?, forKey key: String) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key
        ]
        SecItemDelete(query as CFDictionary)
        guard let value, let data = value.data(using: .utf8) else { return }
        var insert = query
        insert[kSecValueData as String] = data
        insert[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        SecItemAdd(insert as CFDictionary, nil)
    }

    private func getKeychain(_ key: String) -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]
        var result: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data
        else { return nil }
        return String(data: data, encoding: .utf8)
    }

    var accessToken: String? {
        get { getKeychain("access_token") }
        set { setKeychain(newValue, forKey: "access_token") }
    }

    var refreshToken: String? {
        get { getKeychain("refresh_token") }
        set { setKeychain(newValue, forKey: "refresh_token") }
    }

    var username: String? {
        get { getKeychain("username") }
        set { setKeychain(newValue, forKey: "username") }
    }

    var vpnPassword: String? {
        get { getKeychain("vpn_password") }
        set { setKeychain(newValue, forKey: "vpn_password") }
    }

    var sessionExpiresAt: Date? {
        get {
            let ts = defaults.double(forKey: "session_expires_epoch")
            return ts > 0 ? Date(timeIntervalSince1970: ts) : nil
        }
        set {
            if let newValue {
                defaults.set(newValue.timeIntervalSince1970, forKey: "session_expires_epoch")
            } else {
                defaults.removeObject(forKey: "session_expires_epoch")
            }
        }
    }

    var lastRefreshedAt: Date? {
        get {
            let ts = defaults.double(forKey: "last_refreshed_epoch")
            return ts > 0 ? Date(timeIntervalSince1970: ts) : nil
        }
        set {
            if let newValue {
                defaults.set(newValue.timeIntervalSince1970, forKey: "last_refreshed_epoch")
            } else {
                defaults.removeObject(forKey: "last_refreshed_epoch")
            }
        }
    }

    var selectedServerId: String? {
        get { defaults.string(forKey: "selected_server_id") }
        set { defaults.set(newValue, forKey: "selected_server_id") }
    }

    var selectedProtocolRaw: String {
        get { defaults.string(forKey: "selected_protocol") ?? "wireguard" }
        set { defaults.set(newValue, forKey: "selected_protocol") }
    }

    var killSwitchEnabled: Bool {
        get { defaults.object(forKey: "kill_switch") as? Bool ?? false }
        set { defaults.set(newValue, forKey: "kill_switch") }
    }

    var isSessionValid: Bool {
        guard let token = accessToken, !token.isEmpty,
              let rt = refreshToken, !rt.isEmpty else {
            return false
        }
        if let exp = sessionExpiresAt {
            return exp > Date()
        }
        return true
    }

    var needsSlidingRefresh: Bool {
        guard let last = lastRefreshedAt else { return true }
        return Date().timeIntervalSince(last) > 12 * 3600
    }

    var remainingSessionDays: Int {
        guard let exp = sessionExpiresAt else { return 30 }
        let secs = max(0, exp.timeIntervalSinceNow)
        return Int(ceil(secs / 86400.0))
    }

    func saveLoginResponse(_ resp: LoginResponse) {
        accessToken = resp.accessToken
        refreshToken = resp.refreshToken
        username = resp.user.username
        vpnPassword = resp.user.vpnPassword
        lastRefreshedAt = Date()
        if let iso = resp.expiresAt, let parsed = isoFormatter.date(from: iso) {
            sessionExpiresAt = parsed
        } else {
            sessionExpiresAt = Date().addingTimeInterval(30 * 24 * 3600)
        }
    }

    func getOrCreateDeviceId() -> String {
        if let existing = defaults.string(forKey: "device_id"), !existing.isEmpty {
            return existing
        }
        let created = UUID().uuidString
        defaults.set(created, forKey: "device_id")
        return created
    }

    /// Generates and persists a local Curve25519 WireGuard keypair in Keychain.
    func getOrCreateWireGuardKeyPair() -> (privateKeyBase64: String, publicKeyBase64: String) {
        if let existingPriv = getKeychain("wg_private_key"),
           let raw = Data(base64Encoded: existingPriv),
           let key = try? Curve25519.KeyAgreement.PrivateKey(rawRepresentation: raw) {
            return (existingPriv, key.publicKey.rawRepresentation.base64EncodedString())
        }
        let key = Curve25519.KeyAgreement.PrivateKey()
        let privB64 = key.rawRepresentation.base64EncodedString()
        let pubB64 = key.publicKey.rawRepresentation.base64EncodedString()
        setKeychain(privB64, forKey: "wg_private_key")
        return (privB64, pubB64)
    }

    func clearAuth() {
        accessToken = nil
        refreshToken = nil
        username = nil
        vpnPassword = nil
        sessionExpiresAt = nil
        lastRefreshedAt = nil
    }
}
