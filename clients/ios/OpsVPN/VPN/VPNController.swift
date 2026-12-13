import CryptoKit
import Foundation
import NetworkExtension

/// The protocols this app offers. OpenVPN and Cisco AnyConnect need third-party engines on
/// iOS and are not in this version; the other apps keep offering them.
enum VPNProtocol: String, CaseIterable, Identifiable {
    case wireguard
    case ikev2

    var id: String { rawValue }
    var name: String { self == .wireguard ? "WireGuard" : "IKEv2" }
    var tag: String { self == .wireguard ? T("proto_wg_tag") : T("proto_ikev2_ios_tag") }
    var detail: String { self == .wireguard ? T("proto_wg_desc") : T("proto_ikev2_ios_desc") }
}

enum VPNState: Equatable {
    case disconnected
    case connecting
    case connected(since: Date)
    case disconnecting
    case failed(String)

    var isActive: Bool {
        switch self {
        case .connecting, .connected: return true
        default: return false
        }
    }
}

struct Traffic: Equatable {
    var rx: UInt64 = 0
    var tx: UInt64 = 0
    var rxRate: UInt64 = 0
    var txRate: UInt64 = 0
}

/// Creates and drives the system VPN configurations: a packet tunnel (our WireGuard extension)
/// and the built-in IKEv2 client. iOS keeps them; the app only follows their status.
@MainActor
final class VPNController: ObservableObject {
    @Published private(set) var state: VPNState = .disconnected
    @Published private(set) var traffic = Traffic()
    /// The protocol of the configuration that is (or was last) running.
    @Published private(set) var activeProtocol: VPNProtocol?
    @Published private(set) var serverName = ""

    private let storage = Storage.shared
    private var tunnel: NETunnelProviderManager?
    private var observer: NSObjectProtocol?
    private var statsTask: Task<Void, Never>?
    private var connectTask: Task<Void, Never>?
    private var userStopped = false
    private var lastSample: (rx: UInt64, tx: UInt64, at: Date)?

    init() {
        observer = NotificationCenter.default.addObserver(forName: .NEVPNStatusDidChange, object: nil, queue: .main) { [weak self] note in
            guard let connection = note.object as? NEVPNConnection else { return }
            Task { @MainActor in self?.statusChanged(connection) }
        }
        Task { await restore() }
    }

    /// Picks up a VPN that is already running (started earlier, or from Settings).
    func restore() async {
        if let managers = try? await NETunnelProviderManager.loadAllFromPreferences() {
            tunnel = managers.first { ($0.protocolConfiguration as? NETunnelProviderProtocol)?.providerBundleIdentifier == Shared.wireGuardExtension }
        }
        try? await NEVPNManager.shared().loadFromPreferences()
        if let t = tunnel, t.connection.status != .disconnected, t.connection.status != .invalid {
            activeProtocol = .wireguard
            serverName = t.localizedDescription ?? ""
            statusChanged(t.connection)
        } else if NEVPNManager.shared().connection.status != .disconnected, NEVPNManager.shared().connection.status != .invalid {
            activeProtocol = .ikev2
            serverName = NEVPNManager.shared().localizedDescription ?? ""
            statusChanged(NEVPNManager.shared().connection)
        }
    }

    // MARK: Connect / disconnect

    func connect(server: ServerNode, protocol proto: VPNProtocol) {
        connectTask?.cancel()
        connectTask = Task { await doConnect(server: server, proto: proto) }
    }

    private func doConnect(server: ServerNode, proto: VPNProtocol) async {
        userStopped = false
        state = .connecting
        serverName = server.title
        traffic = Traffic()
        do {
            // Only one VPN runs at a time: stop the other kind first.
            await stopAll(except: proto)
            switch proto {
            case .wireguard: try await startWireGuard(server)
            case .ikev2: try await startIKEv2(server)
            }
            activeProtocol = proto
        } catch is CancellationError {
            state = .disconnected
        } catch {
            state = .failed(Self.message(for: error))
        }
    }

    func disconnect() {
        connectTask?.cancel()
        userStopped = true
        tunnel?.connection.stopVPNTunnel()
        NEVPNManager.shared().connection.stopVPNTunnel()
        if case .failed = state { state = .disconnected }
        if case .connecting = state { state = .disconnecting }
    }

    private func stopAll(except proto: VPNProtocol) async {
        if proto != .wireguard, let t = tunnel, t.connection.status != .disconnected { t.connection.stopVPNTunnel() }
        if proto != .ikev2, NEVPNManager.shared().connection.status != .disconnected { NEVPNManager.shared().connection.stopVPNTunnel() }
    }

    /// Removes the VPN configurations from iOS (sign-out, account deleted).
    func removeConfigurations() async {
        disconnect()
        if let managers = try? await NETunnelProviderManager.loadAllFromPreferences() {
            for m in managers { try? await m.removeFromPreferences() }
        }
        let ike = NEVPNManager.shared()
        try? await ike.loadFromPreferences()
        if ike.protocolConfiguration != nil { try? await ike.removeFromPreferences() }
        TunnelKeychain.delete(account: "wireguard")
        tunnel = nil
        activeProtocol = nil
        state = .disconnected
    }

    // MARK: WireGuard

    private func startWireGuard(_ server: ServerNode) async throws {
        let key = storage.wireGuardKey()
        let peer = try await API.shared.registerWireGuard(serverId: server.id, publicKey: key.publicKey.rawRepresentation.base64EncodedString())
        try Task.checkCancellation()

        var conf = """
        [Interface]
        PrivateKey = \(key.rawRepresentation.base64EncodedString())
        Address = \(peer.assignedIp)
        MTU = \((peer.mtu ?? 0) > 0 ? peer.mtu! : 1280)

        """
        let dns = peer.dns.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        if !dns.isEmpty { conf += "DNS = \(dns.joined(separator: ", "))\n" }
        conf += """

        [Peer]
        PublicKey = \(peer.serverPublicKey)
        Endpoint = \(peer.endpoint)
        AllowedIPs = \(peer.allowedIps.isEmpty ? "0.0.0.0/0, ::/0" : peer.allowedIps.joined(separator: ", "))

        """
        if let psk = peer.presharedKey, !psk.isEmpty { conf += "PresharedKey = \(psk)\n" }
        if let ka = peer.persistentKeepalive, ka > 0 { conf += "PersistentKeepalive = \(ka)\n" }

        guard let ref = TunnelKeychain.save(config: conf, account: "wireguard") else {
            throw APIError(status: 0, message: T("err_connect_failed", "WireGuard"))
        }

        let managers = try await NETunnelProviderManager.loadAllFromPreferences()
        let manager = managers.first {
            ($0.protocolConfiguration as? NETunnelProviderProtocol)?.providerBundleIdentifier == Shared.wireGuardExtension
        } ?? NETunnelProviderManager()
        let p = NETunnelProviderProtocol()
        p.providerBundleIdentifier = Shared.wireGuardExtension
        p.serverAddress = server.title
        p.passwordReference = ref
        p.includeAllNetworks = storage.killSwitch
        p.excludeLocalNetworks = true
        manager.protocolConfiguration = p
        manager.localizedDescription = "OpsVPN · \(server.title)"
        manager.isEnabled = true
        manager.isOnDemandEnabled = false
        // The first save shows iOS's "Add VPN Configurations" prompt.
        try await manager.saveToPreferences()
        try await manager.loadFromPreferences()
        try Task.checkCancellation()
        tunnel = manager
        activeProtocol = .wireguard
        try manager.connection.startVPNTunnel()
    }

    // MARK: IKEv2

    private func startIKEv2(_ server: ServerNode) async throws {
        let profile = try await API.shared.ikev2Profile(serverId: server.id)
        try Task.checkCancellation()
        guard let username = storage.username, let passwordRef = storage.vpnPasswordReference() else {
            throw APIError(status: 401, message: T("err_not_signed_in"))
        }
        let ike = NEVPNProtocolIKEv2()
        ike.serverAddress = profile.serverAddress
        ike.remoteIdentifier = profile.remoteId
        ike.localIdentifier = username
        // EAP-MSCHAPv2 with the account's VPN password; the server proves itself with its certificate.
        ike.authenticationMethod = .none
        ike.useExtendedAuthentication = true
        ike.username = username
        ike.passwordReference = passwordRef
        ike.deadPeerDetectionRate = .medium
        // Matches the server (opsvpn-install.sh): aes256gcm16-prfsha384-ecp384, ESP without PFS.
        ike.ikeSecurityAssociationParameters.encryptionAlgorithm = .algorithmAES256GCM
        ike.ikeSecurityAssociationParameters.integrityAlgorithm = .SHA384
        ike.ikeSecurityAssociationParameters.diffieHellmanGroup = .group20
        ike.ikeSecurityAssociationParameters.lifetimeMinutes = 1440
        ike.childSecurityAssociationParameters.encryptionAlgorithm = .algorithmAES256GCM
        ike.childSecurityAssociationParameters.integrityAlgorithm = .SHA384
        ike.childSecurityAssociationParameters.diffieHellmanGroup = .group20
        ike.childSecurityAssociationParameters.lifetimeMinutes = 1440
        ike.enablePFS = false
        ike.disableMOBIKE = false
        ike.includeAllNetworks = storage.killSwitch
        ike.excludeLocalNetworks = true

        let manager = NEVPNManager.shared()
        try await manager.loadFromPreferences()
        manager.protocolConfiguration = ike
        manager.localizedDescription = "OpsVPN · \(server.title)"
        manager.isEnabled = true
        manager.isOnDemandEnabled = false
        try await manager.saveToPreferences()
        try await manager.loadFromPreferences()
        try Task.checkCancellation()
        activeProtocol = .ikev2
        try manager.connection.startVPNTunnel()
    }

    // MARK: Status

    private func isOurs(_ connection: NEVPNConnection) -> Bool {
        switch activeProtocol {
        case .wireguard: return connection === tunnel?.connection
        case .ikev2: return connection === NEVPNManager.shared().connection
        case nil: return true
        }
    }

    private func statusChanged(_ connection: NEVPNConnection) {
        guard isOurs(connection) else { return }
        switch connection.status {
        case .connected:
            state = .connected(since: connection.connectedDate ?? Date())
            startStats()
        case .connecting, .reasserting:
            if case .connected = state, connection.status == .reasserting { return }
            state = .connecting
        case .disconnecting:
            state = .disconnecting
        case .disconnected, .invalid:
            stopStats()
            let wasConnecting = state == .connecting
            if userStopped || !wasConnecting {
                if case .failed = state { return }
                state = .disconnected
                return
            }
            // Failed while connecting: ask iOS why.
            state = .disconnected
            connection.fetchLastDisconnectError { [weak self] error in
                Task { @MainActor in
                    guard let self else { return }
                    let name = self.activeProtocol?.name ?? "VPN"
                    self.state = .failed(error.map(Self.message(for:)) ?? T("err_connect_failed", name))
                }
            }
        @unknown default:
            state = .disconnected
        }
    }

    // MARK: Traffic (WireGuard reports counters; IKEv2 does not)

    private func startStats() {
        stopStats()
        guard activeProtocol == .wireguard, let session = tunnel?.connection as? NETunnelProviderSession else { return }
        statsTask = Task { [weak self] in
            while !Task.isCancelled {
                await self?.sample(session)
                try? await Task.sleep(nanoseconds: 1_000_000_000)
            }
        }
    }

    private func stopStats() {
        statsTask?.cancel()
        statsTask = nil
        lastSample = nil
    }

    private func sample(_ session: NETunnelProviderSession) async {
        let data: Data? = await withCheckedContinuation { cont in
            do {
                try session.sendProviderMessage(Data([0])) { cont.resume(returning: $0) }
            } catch {
                cont.resume(returning: nil)
            }
        }
        guard let data, let s = try? JSONDecoder().decode(TunnelStats.self, from: data) else { return }
        let now = Date()
        var t = Traffic(rx: s.rxBytes, tx: s.txBytes)
        if let last = lastSample {
            let dt = max(now.timeIntervalSince(last.at), 0.5)
            t.rxRate = UInt64(Double(s.rxBytes &- min(last.rx, s.rxBytes)) / dt)
            t.txRate = UInt64(Double(s.txBytes &- min(last.tx, s.txBytes)) / dt)
        }
        lastSample = (s.rxBytes, s.txBytes, now)
        traffic = t
    }

    // MARK: Errors

    static func message(for error: Error) -> String {
        if let e = error as? NEVPNError {
            switch e.code {
            case .configurationReadWriteFailed:
                // Most often: the user tapped "Don't Allow" on the VPN configuration prompt.
                return T("err_connect_failed", "VPN")
            case .connectionFailed: return T("err_connect_failed", "VPN")
            case .configurationInvalid, .configurationDisabled: return T("err_connect_failed", "VPN")
            default: break
            }
        }
        return APIError.readable(error)
    }
}
