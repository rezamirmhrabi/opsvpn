import Foundation
import Security

/// Identifiers and helpers used by both the app and the WireGuard tunnel extension.
enum Shared {
    static let appGroup = "group.com.opsvpn.client"
    static let wireGuardExtension = "com.opsvpn.client.wireguard"

    /// "$(AppIdentifierPrefix)com.opsvpn.client.shared": the prefix (team id + ".") comes from Info.plist.
    static var keychainGroup: String? {
        guard let prefix = Bundle.main.object(forInfoDictionaryKey: "AppIdentifierPrefix") as? String,
              !prefix.isEmpty, !prefix.hasPrefix("$(") else { return nil }
        return prefix + "com.opsvpn.client.shared"
    }
}

/// The WireGuard config (with its private key) lives in the shared Keychain, never in a
/// plain file: the app saves it and hands the extension only a persistent reference to it.
enum TunnelKeychain {
    private static let service = "com.opsvpn.client.tunnel"

    /// Saves the config and returns a persistent reference for NETunnelProviderProtocol.passwordReference.
    static func save(config: String, account: String) -> Data? {
        var base: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        if let group = Shared.keychainGroup { base[kSecAttrAccessGroup as String] = group }
        SecItemDelete(base as CFDictionary)
        var add = base
        add[kSecValueData as String] = Data(config.utf8)
        // The tunnel can be started before the first unlock after a reboot (on-demand rules).
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        add[kSecReturnPersistentRef as String] = true
        var ref: CFTypeRef?
        guard SecItemAdd(add as CFDictionary, &ref) == errSecSuccess else { return nil }
        return ref as? Data
    }

    static func read(reference: Data) -> String? {
        let query: [String: Any] = [
            kSecValuePersistentRef as String: reference,
            kSecReturnData as String: true,
        ]
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func delete(account: String) {
        var q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        if let group = Shared.keychainGroup { q[kSecAttrAccessGroup as String] = group }
        SecItemDelete(q as CFDictionary)
    }
}

/// Byte counters the extension reports when the app asks (sendProviderMessage).
struct TunnelStats: Codable {
    var rxBytes: UInt64
    var txBytes: UInt64
}
