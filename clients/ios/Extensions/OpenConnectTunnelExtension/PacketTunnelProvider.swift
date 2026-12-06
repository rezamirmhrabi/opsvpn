import Foundation
import NetworkExtension

/// Cisco AnyConnect / ocserv NEPacketTunnelProvider.
/// Integration point: link `libopenconnect` XCFramework (built for iOS arm64) and feed CSTP/DTLS packets to `packetFlow`.
final class PacketTunnelProvider: NEPacketTunnelProvider {

    override func startTunnel(options: [String: NSObject]?, completionHandler: @escaping (Error?) -> Void) {
        guard let defaults = UserDefaults(suiteName: "group.com.opsvpn.client"),
              let data = defaults.data(forKey: "oc_tunnel_config"),
              let cfg = try? JSONDecoder().decode(SharedOpenConnectConfig.self, from: data),
              !cfg.serverUrl.isEmpty
        else {
            completionHandler(NSError(domain: "OpsVPN.OpenConnect", code: 1, userInfo: [NSLocalizedDescriptionKey: "Missing OpenConnect config"]))
            return
        }

        // TODO: Once libopenconnect.xcframework is linked, authenticate against cfg.serverUrl
        // with cfg.username / cfg.password and apply NEPacketTunnelNetworkSettings (DNS = cfg.dns).
        completionHandler(
            NSError(
                domain: "OpsVPN.OpenConnect",
                code: 2,
                userInfo: [NSLocalizedDescriptionKey: "libopenconnect.xcframework must be linked in Xcode to activate Cisco AnyConnect on iOS."]
            )
        )
    }

    override func stopTunnel(with reason: NEProviderStopReason, completionHandler: @escaping () -> Void) {
        completionHandler()
    }
}

private struct SharedOpenConnectConfig: Decodable {
    let serverUrl: String
    let username: String
    let password: String
    let dns: String
}
