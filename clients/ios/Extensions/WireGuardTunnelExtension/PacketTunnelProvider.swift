import Foundation
import NetworkExtension
import WireGuardKit

final class PacketTunnelProvider: NEPacketTunnelProvider {
    private lazy var adapter: WireGuardAdapter = {
        WireGuardAdapter(with: self) { logLevel, message in
            NSLog("[OpsVPN-WG %@] %@", String(describing: logLevel), message)
        }
    }()

    override func startTunnel(options: [String: NSObject]?, completionHandler: @escaping (Error?) -> Void) {
        guard let defaults = UserDefaults(suiteName: "group.com.opsvpn.client"),
              let data = defaults.data(forKey: "wg_tunnel_config"),
              let cfg = try? JSONDecoder().decode(SharedWireGuardConfig.self, from: data)
        else {
            completionHandler(NSError(domain: "OpsVPN.WG", code: 1, userInfo: [NSLocalizedDescriptionKey: "Missing WireGuard config"]))
            return
        }

        let wgQuick = """
        [Interface]
        PrivateKey = \(cfg.privateKeyBase64)
        Address = \(cfg.peer.assignedIp)
        DNS = \(cfg.peer.dns)
        MTU = \(cfg.peer.mtu)

        [Peer]
        PublicKey = \(cfg.peer.serverPublicKey)
        PresharedKey = \(cfg.peer.presharedKey)
        Endpoint = \(cfg.peer.endpoint)
        AllowedIPs = \(cfg.peer.allowedIps.joined(separator: ", "))
        PersistentKeepalive = \(cfg.peer.persistentKeepalive)
        """

        do {
            let tunnelConfig = try TunnelConfiguration(fromWgQuickConfig: wgQuick, called: "OpsVPN")
            adapter.start(tunnelConfiguration: tunnelConfig) { adapterError in
                completionHandler(adapterError)
            }
        } catch {
            completionHandler(error)
        }
    }

    override func stopTunnel(with reason: NEProviderStopReason, completionHandler: @escaping () -> Void) {
        adapter.stop { _ in
            completionHandler()
        }
    }
}

private struct SharedWireGuardConfig: Decodable {
    let privateKeyBase64: String
    let peer: Peer

    struct Peer: Decodable {
        let assignedIp: String
        let serverPublicKey: String
        let presharedKey: String
        let endpoint: String
        let dns: String
        let allowedIps: [String]
        let mtu: Int
        let persistentKeepalive: Int
    }
}
