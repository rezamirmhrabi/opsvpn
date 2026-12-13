import CryptoKit
import Foundation
import Security

/// Secrets in the Keychain (this device only), plain settings in UserDefaults.
final class Storage {
    static let shared = Storage()
    private let service = "com.opsvpn.client.secure"
    private let defaults = UserDefaults.standard

    private init() {
        // Keychain items survive deleting the app; a fresh install must not sign in with them.
        if !defaults.bool(forKey: "installed") {
            for key in ["access_token", "refresh_token", "username", "vpn_password", "wg_private_key"] { set(nil, key) }
            defaults.set(true, forKey: "installed")
        }
    }

    // MARK: Keychain

    private func set(_ value: String?, _ key: String) {
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: key]
        SecItemDelete(q as CFDictionary)
        guard let value else { return }
        var add = q
        add[kSecValueData as String] = Data(value.utf8)
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(add as CFDictionary, nil)
    }

    private func get(_ key: String) -> String? {
        let q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: key,
            kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var r: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &r) == errSecSuccess, let d = r as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }

    var accessToken: String? { get { get("access_token") } set { set(newValue, "access_token") } }
    var refreshToken: String? { get { get("refresh_token") } set { set(newValue, "refresh_token") } }
    var username: String? { get { get("username") } set { set(newValue, "username") } }
    var vpnPassword: String? { get { get("vpn_password") } set { set(newValue, "vpn_password") } }

    /// A persistent Keychain reference to the VPN password, which IKEv2 (NEVPNManager) needs.
    func vpnPasswordReference() -> Data? {
        guard let password = vpnPassword else { return nil }
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: "ikev2_password"]
        SecItemDelete(q as CFDictionary)
        var add = q
        add[kSecValueData as String] = Data(password.utf8)
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        add[kSecReturnPersistentRef as String] = true
        var ref: CFTypeRef?
        guard SecItemAdd(add as CFDictionary, &ref) == errSecSuccess else { return nil }
        return ref as? Data
    }

    /// Curve25519 WireGuard key made on this device; the private key never leaves it.
    func wireGuardKey() -> Curve25519.KeyAgreement.PrivateKey {
        if let b64 = get("wg_private_key"), let raw = Data(base64Encoded: b64),
           let key = try? Curve25519.KeyAgreement.PrivateKey(rawRepresentation: raw) {
            return key
        }
        let key = Curve25519.KeyAgreement.PrivateKey()
        set(key.rawRepresentation.base64EncodedString(), "wg_private_key")
        return key
    }

    func clearAuth() {
        accessToken = nil
        refreshToken = nil
        username = nil
        vpnPassword = nil
        authProvider = nil
    }

    // MARK: Settings

    var deviceId: String {
        if let id = defaults.string(forKey: "device_id"), !id.isEmpty { return id }
        let id = UUID().uuidString.lowercased()
        defaults.set(id, forKey: "device_id")
        return id
    }

    /// A removed device id stays blocked on the server, so the next sign-in uses a new one.
    func resetDeviceId() { defaults.removeObject(forKey: "device_id") }

    var authProvider: String? { get { defaults.string(forKey: "provider") } set { defaults.set(newValue, forKey: "provider") } }
    var selectedServerId: String? { get { defaults.string(forKey: "server") } set { defaults.set(newValue, forKey: "server") } }
    var protocolRaw: String { get { defaults.string(forKey: "protocol") ?? VPNProtocol.wireguard.rawValue } set { defaults.set(newValue, forKey: "protocol") } }
    var killSwitch: Bool { get { defaults.object(forKey: "kill_switch") as? Bool ?? false } set { defaults.set(newValue, forKey: "kill_switch") } }
    var connectOnLaunch: Bool { get { defaults.bool(forKey: "auto_connect") } set { defaults.set(newValue, forKey: "auto_connect") } }
    var favorites: Set<String> {
        get { Set(defaults.stringArray(forKey: "favorites") ?? []) }
        set { defaults.set(Array(newValue), forKey: "favorites") }
    }
    /// "system", "light" or "dark".
    var theme: String { get { defaults.string(forKey: "theme") ?? "system" } set { defaults.set(newValue, forKey: "theme") } }
    /// "" follows the iPhone's language.
    var language: String { get { defaults.string(forKey: "language") ?? "" } set { defaults.set(newValue, forKey: "language") } }

    func resetVpnSettings() {
        for k in ["protocol", "kill_switch", "auto_connect"] { defaults.removeObject(forKey: k) }
    }
}
