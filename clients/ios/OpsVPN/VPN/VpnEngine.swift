import Combine
import Foundation
import NetworkExtension
import UIKit

enum OpsProtocol: String, CaseIterable, Identifiable {
    case wireguard = "wireguard"
    case ikev2 = "ikev2"
    case openvpnUdp = "openvpn_udp"
    case openvpnTcp = "openvpn_tcp"
    case openconnect = "openconnect"

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .wireguard: return "WireGuard"
        case .ikev2: return "IKEv2 / IPsec"
        case .openvpnUdp: return "OpenVPN (UDP)"
        case .openvpnTcp: return "OpenVPN (TCP)"
        case .openconnect: return "Cisco AnyConnect"
        }
    }

    var subtitle: String {
        switch self {
        case .wireguard: return "Fastest • Curve25519 • UDP 51820"
        case .ikev2: return "Native iOS • EAP-MSCHAPv2 • UDP 500/4500"
        case .openvpnUdp: return "Balanced • UDP 1194 • TLS-crypt"
        case .openvpnTcp: return "Firewall bypass • TCP 8443"
        case .openconnect: return "ocserv compatible • TCP/UDP 443"
        }
    }

    var extensionBundleId: String? {
        switch self {
        case .wireguard: return "com.opsvpn.client.wireguard"
        case .ikev2: return nil // Uses native NEVPNManager
        case .openvpnUdp, .openvpnTcp: return "com.opsvpn.client.openvpn"
        case .openconnect: return "com.opsvpn.client.openconnect"
        }
    }
}

enum OpsConnectionState: Equatable {
    case disconnected
    case connecting(serverName: String)
    case connected(serverName: String, connectedAt: Date)
    case error(String)
}

@MainActor
final class VPNCoordinator: ObservableObject {
    @Published var state: OpsConnectionState = .disconnected
    @Published var servers: [ServerNode] = []
    @Published var selectedServer: ServerNode?
    @Published var selectedProtocol: OpsProtocol = OpsProtocol(rawValue: KeychainStore.shared.selectedProtocolRaw) ?? .wireguard
    @Published var killSwitchEnabled: Bool = KeychainStore.shared.killSwitchEnabled

    private var statusObserver: NSObjectProtocol?
    private var activeManager: NEVPNManager?

    init() {
        statusObserver = NotificationCenter.default.addObserver(
            forName: .NEVPNStatusDidChange,
            object: nil,
            queue: .main
        ) { [weak self] notification in
            guard let self, let connection = notification.object as? NEVPNConnection else { return }
            Task { @MainActor in
                self.syncStatus(connection.status)
            }
        }
    }

    deinit {
        if let statusObserver {
            NotificationCenter.default.removeObserver(statusObserver)
        }
    }

    private func syncStatus(_ status: NEVPNStatus) {
        let name = selectedServer?.name ?? "OpsVPN"
        switch status {
        case .connected:
            state = .connected(serverName: name, connectedAt: Date())
        case .connecting, .reasserting:
            state = .connecting(serverName: name)
        case .disconnected, .disconnecting, .invalid:
            if case .error = state { return }
            state = .disconnected
        @unknown default:
            state = .disconnected
        }
    }

    func loadServers() async {
        do {
            let list = try await OpsAPIClient.shared.fetchServers()
            servers = list
            let savedId = KeychainStore.shared.selectedServerId
            selectedServer = list.first(where: { $0.id == savedId }) ?? list.first
        } catch {
            state = .error(error.localizedDescription)
        }
    }

    func connect() async {
        guard let server = selectedServer else {
            state = .error("Please select a server first")
            return
        }
        guard let username = KeychainStore.shared.username,
              let vpnPassword = KeychainStore.shared.vpnPassword else {
            state = .error("Missing VPN credentials")
            return
        }

        state = .connecting(serverName: server.name)

        do {
            switch selectedProtocol {
            case .ikev2:
                try await connectNativeIkev2(server: server, username: username, password: vpnPassword)
            case .wireguard:
                let pair = KeychainStore.shared.getOrCreateWireGuardKeyPair()
                let peer = try await OpsAPIClient.shared.registerWireGuard(
                    serverId: server.id,
                    deviceId: KeychainStore.shared.getOrCreateDeviceId(),
                    deviceName: UIDevice.current.name,
                    publicKey: pair.publicKeyBase64
                )
                let payload = SharedWireGuardTunnelConfig(privateKeyBase64: pair.privateKeyBase64, peer: peer)
                let data = try JSONEncoder().encode(payload)
                KeychainStore.shared.saveSharedTunnelPayload(data, forKey: "wg_tunnel_config")
                try await startPacketTunnel(bundleId: "com.opsvpn.client.wireguard", serverName: server.name)

            case .openvpnUdp, .openvpnTcp:
                let transport = selectedProtocol == .openvpnTcp ? "tcp" : "udp"
                let profile = try await OpsAPIClient.shared.fetchOpenVpnProfile(serverId: server.id, transport: transport)
                let payload = SharedOpenVpnTunnelConfig(
                    ovpnProfile: profile.ovpnProfile,
                    username: username,
                    password: vpnPassword
                )
                let data = try JSONEncoder().encode(payload)
                KeychainStore.shared.saveSharedTunnelPayload(data, forKey: "ovpn_tunnel_config")
                try await startPacketTunnel(bundleId: "com.opsvpn.client.openvpn", serverName: server.name)

            case .openconnect:
                let profile = try await OpsAPIClient.shared.fetchOpenConnectProfile(serverId: server.id)
                let payload = SharedOpenConnectTunnelConfig(
                    serverUrl: profile.serverUrl,
                    username: username,
                    password: vpnPassword,
                    dns: profile.dns
                )
                let data = try JSONEncoder().encode(payload)
                KeychainStore.shared.saveSharedTunnelPayload(data, forKey: "oc_tunnel_config")
                try await startPacketTunnel(bundleId: "com.opsvpn.client.openconnect", serverName: server.name)
            }
        } catch {
            state = .error(error.localizedDescription)
        }
    }

    func disconnect() async {
        if let activeManager {
            activeManager.connection.stopVPNTunnel()
        }
        let managers = (try? await NETunnelProviderManager.loadAllFromPreferences()) ?? []
        managers.forEach { $0.connection.stopVPNTunnel() }
        NEVPNManager.shared().connection.stopVPNTunnel()
        state = .disconnected
    }

    private func connectNativeIkev2(server: ServerNode, username: String, password: String) async throws {
        let profile = try await OpsAPIClient.shared.fetchIkev2Profile(serverId: server.id)
        let manager = NEVPNManager.shared()
        try await manager.loadFromPreferences()

        let ikev2 = NEVPNProtocolIKEv2()
        ikev2.serverAddress = profile.serverAddress
        ikev2.remoteIdentifier = profile.remoteId
        ikev2.localIdentifier = username
        ikev2.authenticationMethod = .none
        ikev2.useExtendedAuthentication = true
        ikev2.username = username
        ikev2.passwordReference = KeychainStore.shared.setAndGetPersistentRef(password)
        ikev2.deadPeerDetectionRate = .medium
        ikev2.enablePFS = true
        ikev2.includeAllNetworks = killSwitchEnabled
        ikev2.excludeLocalNetworks = !killSwitchEnabled
        ikev2.ikeSecurityAssociationParameters.encryptionAlgorithm = .algorithmAES256GCM
        ikev2.ikeSecurityAssociationParameters.integrityAlgorithm = .SHA384
        ikev2.ikeSecurityAssociationParameters.diffieHellmanGroup = .group20
        ikev2.childSecurityAssociationParameters.encryptionAlgorithm = .algorithmAES256GCM
        ikev2.childSecurityAssociationParameters.diffieHellmanGroup = .group20

        manager.protocolConfiguration = ikev2
        manager.localizedDescription = "OpsVPN • \(server.name)"
        manager.isEnabled = true
        try await manager.saveToPreferences()
        try await manager.loadFromPreferences()
        activeManager = manager
        try manager.connection.startVPNTunnel()
    }

    private func startPacketTunnel(bundleId: String, serverName: String) async throws {
        let all = try await NETunnelProviderManager.loadAllFromPreferences()
        let manager = all.first {
            ($0.protocolConfiguration as? NETunnelProviderProtocol)?.providerBundleIdentifier == bundleId
        } ?? NETunnelProviderManager()

        let proto = NETunnelProviderProtocol()
        proto.providerBundleIdentifier = bundleId
        proto.serverAddress = serverName
        proto.includeAllNetworks = killSwitchEnabled
        proto.excludeLocalNetworks = !killSwitchEnabled

        manager.protocolConfiguration = proto
        manager.localizedDescription = "OpsVPN (\(selectedProtocol.displayName))"
        manager.isEnabled = true

        try await manager.saveToPreferences()
        try await manager.loadFromPreferences()
        activeManager = manager
        try manager.connection.startVPNTunnel()
    }
}
