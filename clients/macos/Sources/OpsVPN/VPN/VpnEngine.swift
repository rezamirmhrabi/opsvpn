import Combine
import Foundation

enum OpsMacProtocol: String, CaseIterable, Identifiable {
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
        case .ikev2: return "Native macOS • EAP-MSCHAPv2 • UDP 500/4500"
        case .openvpnUdp: return "Balanced • UDP 1194 • TLS-crypt"
        case .openvpnTcp: return "Firewall bypass • TCP 8443"
        case .openconnect: return "ocserv compatible • TCP/UDP 443"
        }
    }
}

enum OpsMacConnectionState: Equatable {
    case disconnected
    case connecting(serverName: String)
    case connected(serverName: String, connectedAt: Date)
    case error(String)
}

struct MacTrafficStats {
    var rxBytes: UInt64 = 0
    var txBytes: UInt64 = 0
    var rxPerSec: UInt64 = 0
    var txPerSec: UInt64 = 0
}

@MainActor
final class MacVPNCoordinator: ObservableObject {
    @Published var state: OpsMacConnectionState = .disconnected
    @Published var servers: [ServerNode] = []
    @Published var selectedServer: ServerNode?
    @Published var selectedProtocol: OpsMacProtocol = OpsMacProtocol(rawValue: SessionStore.shared.selectedProtocolRaw) ?? .wireguard
    @Published var killSwitchEnabled: Bool = SessionStore.shared.killSwitchEnabled
    @Published var stats = MacTrafficStats()
    @Published var sessionDaysLeft: Int = SessionStore.shared.remainingSessionDays

    private let runtimeDir = FileManager.default.homeDirectoryForCurrentUser
        .appendingPathComponent(".config/opsvpn", isDirectory: true)
    private var statsTimer: Timer?
    private var prevRx: UInt64 = 0
    private var prevTx: UInt64 = 0
    private var activeTunnelKind: OpsMacProtocol?

    init() {
        try? FileManager.default.createDirectory(at: runtimeDir, withIntermediateDirectories: true)
    }

    func bootstrapSessionAndServers() async {
        if SessionStore.shared.needsSlidingRefresh {
            _ = await OpsAPIClient.shared.refreshSessionIfPossible()
        }
        sessionDaysLeft = SessionStore.shared.remainingSessionDays
        await loadServers()
    }

    func loadServers() async {
        do {
            let list = try await OpsAPIClient.shared.fetchServers()
            servers = list
            let savedId = SessionStore.shared.selectedServerId
            selectedServer = list.first(where: { $0.id == savedId }) ?? list.first
            sessionDaysLeft = SessionStore.shared.remainingSessionDays
        } catch {
            if case .disconnected = state {
                state = .error(error.localizedDescription)
            }
        }
    }

    func connect() async {
        guard let server = selectedServer else {
            state = .error("Please select a server first.")
            return
        }
        guard let username = SessionStore.shared.username,
              let vpnPassword = SessionStore.shared.vpnPassword else {
            state = .error("Missing VPN credentials.")
            return
        }

        state = .connecting(serverName: server.name)

        do {
            try await disconnectInternal(clearState: false)
            let ksScript = killSwitchEnabled ? PfKillSwitch.enableScript(vpnServerHost: server.domain) : ""

            switch selectedProtocol {
            case .wireguard:
                guard let wgQuick = MacPrivilegeHelper.resolveBinary("wg-quick") else {
                    throw MacPrivilegeError.binaryNotFound("wg-quick", "brew install wireguard-tools")
                }
                let pair = SessionStore.shared.getOrCreateWireGuardKeyPair()
                let peer = try await OpsAPIClient.shared.registerWireGuard(
                    serverId: server.id,
                    publicKey: pair.publicKeyBase64
                )
                let confPath = runtimeDir.appendingPathComponent("opsvpn-wg0.conf").path
                let confText = """
                [Interface]
                PrivateKey = \(pair.privateKeyBase64)
                Address = \(peer.assignedIp)
                DNS = \(peer.dns)
                MTU = \(peer.mtu)

                [Peer]
                PublicKey = \(peer.serverPublicKey)
                PresharedKey = \(peer.presharedKey)
                Endpoint = \(peer.endpoint)
                AllowedIPs = \(peer.allowedIps.joined(separator: ", "))
                PersistentKeepalive = \(peer.persistentKeepalive)
                """
                try confText.write(toFile: confPath, atomically: true, encoding: .utf8)
                chmod(confPath, 0o600)

                let cmd = """
                \(MacPrivilegeHelper.shellQuote(wgQuick)) down \(MacPrivilegeHelper.shellQuote(confPath)) >/dev/null 2>&1 || true
                \(MacPrivilegeHelper.shellQuote(wgQuick)) up \(MacPrivilegeHelper.shellQuote(confPath))
                \(ksScript)
                """
                try MacPrivilegeHelper.runElevated(cmd)

            case .ikev2:
                let profile = try await OpsAPIClient.shared.fetchIkev2Profile(serverId: server.id)
                try connectIkev2(profile: profile, username: username, password: vpnPassword, ksScript: ksScript)

            case .openvpnUdp, .openvpnTcp:
                guard let ovpnBin = MacPrivilegeHelper.resolveBinary("openvpn") else {
                    throw MacPrivilegeError.binaryNotFound("openvpn", "brew install openvpn")
                }
                let transport = selectedProtocol == .openvpnTcp ? "tcp" : "udp"
                let profile = try await OpsAPIClient.shared.fetchOpenVpnProfile(serverId: server.id, transport: transport)
                let authPath = runtimeDir.appendingPathComponent("ovpn-auth.txt").path
                let ovpnPath = runtimeDir.appendingPathComponent("client.ovpn").path
                let pidPath = runtimeDir.appendingPathComponent("openvpn.pid").path

                try "\(username)\n\(vpnPassword)\n".write(toFile: authPath, atomically: true, encoding: .utf8)
                chmod(authPath, 0o600)

                let sanitized = profile.ovpnProfile.replacingOccurrences(
                    of: "auth-user-pass",
                    with: "auth-user-pass \(authPath)"
                )
                try sanitized.write(toFile: ovpnPath, atomically: true, encoding: .utf8)
                chmod(ovpnPath, 0o600)

                let cmd = """
                if [ -f \(MacPrivilegeHelper.shellQuote(pidPath)) ]; then kill "$(cat \(MacPrivilegeHelper.shellQuote(pidPath)))" >/dev/null 2>&1 || true; fi
                \(MacPrivilegeHelper.shellQuote(ovpnBin)) --config \(MacPrivilegeHelper.shellQuote(ovpnPath)) --writepid \(MacPrivilegeHelper.shellQuote(pidPath)) --daemon --log \(MacPrivilegeHelper.shellQuote(runtimeDir.appendingPathComponent("openvpn.log").path))
                \(ksScript)
                """
                try MacPrivilegeHelper.runElevated(cmd)

            case .openconnect:
                guard let ocBin = MacPrivilegeHelper.resolveBinary("openconnect") else {
                    throw MacPrivilegeError.binaryNotFound("openconnect", "brew install openconnect")
                }
                let profile = try await OpsAPIClient.shared.fetchOpenConnectProfile(serverId: server.id)
                let passPath = runtimeDir.appendingPathComponent("oc-pass.txt").path
                let pidPath = runtimeDir.appendingPathComponent("openconnect.pid").path

                try "\(vpnPassword)\n".write(toFile: passPath, atomically: true, encoding: .utf8)
                chmod(passPath, 0o600)

                let cmd = """
                if [ -f \(MacPrivilegeHelper.shellQuote(pidPath)) ]; then kill "$(cat \(MacPrivilegeHelper.shellQuote(pidPath)))" >/dev/null 2>&1 || true; fi
                \(MacPrivilegeHelper.shellQuote(ocBin)) --protocol=anyconnect --background --pid-file=\(MacPrivilegeHelper.shellQuote(pidPath)) --user=\(MacPrivilegeHelper.shellQuote(username)) --passwd-on-stdin \(MacPrivilegeHelper.shellQuote(profile.serverUrl)) < \(MacPrivilegeHelper.shellQuote(passPath))
                \(ksScript)
                """
                try MacPrivilegeHelper.runElevated(cmd)
            }

            activeTunnelKind = selectedProtocol
            state = .connected(serverName: server.name, connectedAt: Date())
            startStatsMonitor()
        } catch {
            state = .error(error.localizedDescription)
        }
    }

    func disconnect() async {
        try? await disconnectInternal(clearState: true)
    }

    private func disconnectInternal(clearState: Bool) async throws {
        stopStatsMonitor()
        let wgConf = runtimeDir.appendingPathComponent("opsvpn-wg0.conf").path
        let ovpnPid = runtimeDir.appendingPathComponent("openvpn.pid").path
        let ocPid = runtimeDir.appendingPathComponent("openconnect.pid").path

        var teardownParts: [String] = []
        if let wgQuick = MacPrivilegeHelper.resolveBinary("wg-quick"),
           FileManager.default.fileExists(atPath: wgConf) {
            teardownParts.append("\(MacPrivilegeHelper.shellQuote(wgQuick)) down \(MacPrivilegeHelper.shellQuote(wgConf)) >/dev/null 2>&1 || true")
        }
        if FileManager.default.fileExists(atPath: ovpnPid) {
            teardownParts.append("kill \"$(cat \(MacPrivilegeHelper.shellQuote(ovpnPid)))\" >/dev/null 2>&1 || true; rm -f \(MacPrivilegeHelper.shellQuote(ovpnPid))")
        }
        if FileManager.default.fileExists(atPath: ocPid) {
            teardownParts.append("kill \"$(cat \(MacPrivilegeHelper.shellQuote(ocPid)))\" >/dev/null 2>&1 || true; rm -f \(MacPrivilegeHelper.shellQuote(ocPid))")
        }
        teardownParts.append(PfKillSwitch.disableScript())

        // Disconnect native IKEv2 if active
        _ = try? MacPrivilegeHelper.runLocal("/usr/sbin/scutil", args: ["--nc", "stop", "OpsVPN-IKEv2"])

        if !teardownParts.isEmpty && activeTunnelKind != .ikev2 {
            _ = try? MacPrivilegeHelper.runElevated(teardownParts.joined(separator: "\n"))
        }

        activeTunnelKind = nil
        if clearState {
            state = .disconnected
            stats = MacTrafficStats()
        }
    }

    private func connectIkev2(
        profile: Ikev2ProfileResponse,
        username: String,
        password: String,
        ksScript: String
    ) throws {
        let ncList = (try? MacPrivilegeHelper.runLocal("/usr/sbin/scutil", args: ["--nc", "list"])) ?? ""
        if !ncList.contains("OpsVPN-IKEv2") {
            let mobileConfig = buildIkev2MobileConfig(
                serverAddress: profile.serverAddress,
                remoteId: profile.remoteId,
                username: username,
                password: password
            )
            let profilePath = runtimeDir.appendingPathComponent("OpsVPN-IKEv2.mobileconfig").path
            try mobileConfig.write(toFile: profilePath, atomically: true, encoding: .utf8)
            _ = try? MacPrivilegeHelper.runLocal("/usr/bin/open", args: [profilePath])
            throw MacPrivilegeError.commandFailed(
                "One-time setup: Approve the 'OpsVPN-IKEv2' profile in System Settings -> Privacy & Security -> Profiles, then click Connect again."
            )
        }

        _ = try MacPrivilegeHelper.runLocal(
            "/usr/sbin/scutil",
            args: ["--nc", "start", "OpsVPN-IKEv2", "--user", username, "--password", password]
        )
        if !ksScript.isEmpty {
            try MacPrivilegeHelper.runElevated(ksScript)
        }
    }

    private func buildIkev2MobileConfig(
        serverAddress: String,
        remoteId: String,
        username: String,
        password: String
    ) -> String {
        let rootUuid = UUID().uuidString
        let vpnUuid = UUID().uuidString
        return """
        <?xml version="1.0" encoding="UTF-8"?>
        <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
        <plist version="1.0">
        <dict>
            <key>PayloadContent</key>
            <array>
                <dict>
                    <key>IKEv2</key>
                    <dict>
                        <key>AuthenticationMethod</key>
                        <string>None</string>
                        <key>ChildSecurityAssociationParameters</key>
                        <dict>
                            <key>DiffieHellmanGroup</key>
                            <integer>20</integer>
                            <key>EncryptionAlgorithm</key>
                            <string>AES-256-GCM</string>
                            <key>IntegrityAlgorithm</key>
                            <string>SHA2-384</string>
                        </dict>
                        <key>DeadPeerDetectionRate</key>
                        <string>Medium</string>
                        <key>EnablePFS</key>
                        <integer>1</integer>
                        <key>ExtendedAuthEnabled</key>
                        <integer>1</integer>
                        <key>AuthName</key>
                        <string>\(username)</string>
                        <key>AuthPassword</key>
                        <string>\(password)</string>
                        <key>IKESecurityAssociationParameters</key>
                        <dict>
                            <key>DiffieHellmanGroup</key>
                            <integer>20</integer>
                            <key>EncryptionAlgorithm</key>
                            <string>AES-256-GCM</string>
                            <key>IntegrityAlgorithm</key>
                            <string>SHA2-384</string>
                        </dict>
                        <key>RemoteAddress</key>
                        <string>\(serverAddress)</string>
                        <key>RemoteIdentifier</key>
                        <string>\(remoteId)</string>
                    </dict>
                    <key>PayloadDisplayName</key>
                    <string>OpsVPN-IKEv2</string>
                    <key>PayloadIdentifier</key>
                    <string>com.opsvpn.ikev2.\(vpnUuid)</string>
                    <key>PayloadType</key>
                    <string>com.apple.vpn.managed</string>
                    <key>PayloadUUID</key>
                    <string>\(vpnUuid)</string>
                    <key>PayloadVersion</key>
                    <integer>1</integer>
                    <key>UserDefinedName</key>
                    <string>OpsVPN-IKEv2</string>
                    <key>VPNType</key>
                    <string>IKEv2</string>
                </dict>
            </array>
            <key>PayloadDisplayName</key>
            <string>OpsVPN IKEv2 Profile</string>
            <key>PayloadIdentifier</key>
            <string>com.opsvpn.profile.\(rootUuid)</string>
            <key>PayloadType</key>
            <string>Configuration</string>
            <key>PayloadUUID</key>
            <string>\(rootUuid)</string>
            <key>PayloadVersion</key>
            <integer>1</integer>
        </dict>
        </plist>
        """
    }

    private func startStatsMonitor() {
        prevRx = 0
        prevTx = 0
        statsTimer?.invalidate()
        statsTimer = Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.sampleTunnelBytes()
            }
        }
    }

    private func stopStatsMonitor() {
        statsTimer?.invalidate()
        statsTimer = nil
    }

    private func sampleTunnelBytes() {
        guard let out = try? MacPrivilegeHelper.runLocal("/usr/sbin/netstat", args: ["-ibn"]) else { return }
        var totalRx: UInt64 = 0
        var totalTx: UInt64 = 0
        for line in out.split(separator: "\n") {
            let cols = line.split(whereSeparator: { $0.isWhitespace })
            guard cols.count >= 10 else { continue }
            let iface = String(cols[0])
            if (iface.hasPrefix("utun") || iface.hasPrefix("ipsec")) && cols[2].contains("<Link#") {
                if let rx = UInt64(cols[6]), let tx = UInt64(cols[9]) {
                    totalRx += rx
                    totalTx += tx
                }
            }
        }
        let dRx = prevRx > 0 && totalRx >= prevRx ? UInt64(Double(totalRx - prevRx) / 1.5) : 0
        let dTx = prevTx > 0 && totalTx >= prevTx ? UInt64(Double(totalTx - prevTx) / 1.5) : 0
        prevRx = totalRx
        prevTx = totalTx
        stats = MacTrafficStats(rxBytes: totalRx, txBytes: totalTx, rxPerSec: dRx, txPerSec: dTx)
    }
}
