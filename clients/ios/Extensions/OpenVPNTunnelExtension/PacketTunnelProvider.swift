import Foundation
import NetworkExtension

/// OpenVPN NEPacketTunnelProvider.
/// Integration point: link `OpenVPNAdapter` (TunnelKitOpenVPN / OpenVPN3 C++ CocoaPod/SPM)
/// and forward `ovpnProfile`, `username`, and `password` to `OpenVPNAdapter.apply(configuration:)`.
final class PacketTunnelProvider: NEPacketTunnelProvider {

    override func startTunnel(options: [String: NSObject]?, completionHandler: @escaping (Error?) -> Void) {
        guard let defaults = UserDefaults(suiteName: "group.com.opsvpn.client"),
              let data = defaults.data(forKey: "ovpn_tunnel_config"),
              let cfg = try? JSONDecoder().decode(SharedOpenVpnConfig.self, from: data),
              !cfg.ovpnProfile.isEmpty
        else {
            completionHandler(NSError(domain: "OpsVPN.OpenVPN", code: 1, userInfo: [NSLocalizedDescriptionKey: "Missing OpenVPN profile"]))
            return
        }

        // TODO: Once OpenVPNAdapter is linked in Xcode, initialize OpenVPNAdapter,
        // apply cfg.ovpnProfile + credentials (cfg.username / cfg.password), and call adapter.connect(using: packetFlow).
        completionHandler(
            NSError(
                domain: "OpsVPN.OpenVPN",
                code: 2,
                userInfo: [NSLocalizedDescriptionKey: "OpenVPNAdapter framework must be linked in Xcode to activate OpenVPN on iOS."]
            )
        )
    }

    override func stopTunnel(with reason: NEProviderStopReason, completionHandler: @escaping () -> Void) {
        completionHandler()
    }
}

private struct SharedOpenVpnConfig: Decodable {
    let ovpnProfile: String
    let username: String
    let password: String
}
