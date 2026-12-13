import Foundation
import NetworkExtension
import os
import WireGuardKit

/// Runs the WireGuard tunnel. The app writes the wg-quick config to the shared Keychain and
/// passes its persistent reference in the tunnel's passwordReference.
final class PacketTunnelProvider: NEPacketTunnelProvider {
    private let log = Logger(subsystem: "com.opsvpn.client.wireguard", category: "tunnel")

    private lazy var adapter = WireGuardAdapter(with: self) { [log] level, message in
        log.log(level: level == .error ? .error : .info, "\(message, privacy: .public)")
    }

    override func startTunnel(options: [String: NSObject]?, completionHandler: @escaping (Error?) -> Void) {
        guard let proto = protocolConfiguration as? NETunnelProviderProtocol,
              let ref = proto.passwordReference,
              let wgQuick = TunnelKeychain.read(reference: ref)
        else {
            completionHandler(TunnelError.missingConfig)
            return
        }
        let config: TunnelConfiguration
        do {
            config = try TunnelConfiguration(fromWgQuickConfig: wgQuick, called: "OpsVPN")
        } catch {
            completionHandler(TunnelError.badConfig)
            return
        }
        adapter.start(tunnelConfiguration: config) { [log] error in
            if let error {
                log.error("start failed: \(String(describing: error), privacy: .public)")
                completionHandler(TunnelError.startFailed(String(describing: error)))
            } else {
                completionHandler(nil)
            }
        }
    }

    override func stopTunnel(with reason: NEProviderStopReason, completionHandler: @escaping () -> Void) {
        adapter.stop { _ in completionHandler() }
    }

    /// The app polls this for the traffic counters shown on the home screen.
    override func handleAppMessage(_ messageData: Data, completionHandler: ((Data?) -> Void)?) {
        guard let completionHandler else { return }
        adapter.getRuntimeConfiguration { settings in
            var rx: UInt64 = 0, tx: UInt64 = 0
            for line in (settings ?? "").split(separator: "\n") {
                if line.hasPrefix("rx_bytes=") { rx += UInt64(line.dropFirst(9)) ?? 0 }
                if line.hasPrefix("tx_bytes=") { tx += UInt64(line.dropFirst(9)) ?? 0 }
            }
            completionHandler(try? JSONEncoder().encode(TunnelStats(rxBytes: rx, txBytes: tx)))
        }
    }
}

enum TunnelError: LocalizedError {
    case missingConfig, badConfig, startFailed(String)

    var errorDescription: String? {
        switch self {
        case .missingConfig: return "The WireGuard configuration is missing. Connect again from the app."
        case .badConfig: return "The WireGuard configuration from the server is not valid."
        case .startFailed(let detail): return "WireGuard could not start (\(detail))."
        }
    }
}
