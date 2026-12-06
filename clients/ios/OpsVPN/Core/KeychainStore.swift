import CryptoKit
import Foundation
import Security

final class KeychainStore {
    static let shared = KeychainStore()
    static let appGroupId = "group.com.opsvpn.client"

    private let service = "com.opsvpn.client.secure"
    private let defaults = UserDefaults(suiteName: KeychainStore.appGroupId) ?? .standard

    private init() {}

    func set(_ value: String?, forKey key: String) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key
        ]
        SecItemDelete(query as CFDictionary)
        guard let value, let data = value.data(using: .utf8) else { return }
        var insert = query
        insert[kSecValueData as String] = data
        insert[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(insert as CFDictionary, nil)
    }

    func get(_ key: String) -> String? {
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

    /// Returns a persistent NEVPNProtocol passwordReference in Keychain for IKEv2 EAP-MSCHAPv2.
    func setAndGetPersistentRef(_ password: String, account: String = "ikev2_vpn_password") -> Data? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account
        ]
        SecItemDelete(query as CFDictionary)
        guard let data = password.data(using: .utf8) else { return nil }
        var insert = query
        insert[kSecValueData as String] = data
        insert[kSecReturnPersistentRef as String] = true
        insert[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        var ref: AnyObject?
        guard SecItemAdd(insert as CFDictionary, &ref) == errSecSuccess else { return nil }
        return ref as? Data
    }

    var accessToken: String? {
        get { get("access_token") }
        set { set(newValue, forKey: "access_token") }
    }

    var refreshToken: String? {
        get { get("refresh_token") }
        set { set(newValue, forKey: "refresh_token") }
    }

    var sessionExpiresAt: String? {
        get { defaults.string(forKey: "session_expires_at") }
        set { defaults.set(newValue, forKey: "session_expires_at") }
    }

    var username: String? {
        get { get("username") }
        set { set(newValue, forKey: "username") }
    }

    var vpnPassword: String? {
        get { get("vpn_password") }
        set { set(newValue, forKey: "vpn_password") }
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
        get { defaults.object(forKey: "kill_switch") as? Bool ?? true }
        set { defaults.set(newValue, forKey: "kill_switch") }
    }

    func getOrCreateDeviceId() -> String {
        if let existing = defaults.string(forKey: "device_id"), !existing.isEmpty {
            return existing
        }
        let created = UUID().uuidString
        defaults.set(created, forKey: "device_id")
        return created
    }

    /// Generates a Curve25519 WireGuard keypair locally; private key never leaves the device.
    func getOrCreateWireGuardKeyPair() -> (privateKeyBase64: String, publicKeyBase64: String) {
        if let existingPriv = get("wg_private_key"),
           let raw = Data(base64Encoded: existingPriv),
           let key = try? Curve25519.KeyAgreement.PrivateKey(rawRepresentation: raw) {
            return (existingPriv, key.publicKey.rawRepresentation.base64EncodedString())
        }
        let key = Curve25519.KeyAgreement.PrivateKey()
        let privB64 = key.rawRepresentation.base64EncodedString()
        let pubB64 = key.publicKey.rawRepresentation.base64EncodedString()
        set(privB64, forKey: "wg_private_key")
        return (privB64, pubB64)
    }

    func saveSharedTunnelPayload(_ data: Data, forKey key: String) {
        defaults.set(data, forKey: key)
    }

    func clearAuth() {
        accessToken = nil
        refreshToken = nil
        sessionExpiresAt = nil
        username = nil
        vpnPassword = nil
    }
}
