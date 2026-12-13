import Combine
import Foundation
import SwiftUI

enum Phase { case auth, main }

/// App state shared by every screen: account, servers, settings and the VPN.
@MainActor
final class AppModel: ObservableObject {
    let vpn = VPNController()
    private let storage = Storage.shared
    private let api = API.shared
    private var bag = Set<AnyCancellable>()
    private var pollTask: Task<Void, Never>?

    @Published var phase: Phase
    @Published var authError: String?
    /// Which sign-in action is running: "signin", "signup", "google", "apple".
    @Published var busy: String?
    @Published var config = AppConfig()

    @Published var servers: [ServerNode] = []
    @Published var serversError: String?
    @Published var loadingServers = false
    @Published var selectedServerId: String?
    @Published var favorites: Set<String>
    @Published var latency: [String: Int] = [:]

    @Published var me: MeResponse?
    @Published var devices: [AccountDevice]?
    @Published var devicesError: String?

    @Published var proto: VPNProtocol
    @Published var killSwitch: Bool
    @Published var connectOnLaunch: Bool
    @Published var theme: String
    @Published var language: String
    /// Bumped when the language changes so every view re-reads its text.
    @Published var languageVersion = 0

    init() {
        L10n.use(storage.language)
        phase = storage.accessToken == nil ? .auth : .main
        favorites = storage.favorites
        selectedServerId = storage.selectedServerId
        proto = VPNProtocol(rawValue: storage.protocolRaw) ?? .wireguard
        killSwitch = storage.killSwitch
        connectOnLaunch = storage.connectOnLaunch
        theme = storage.theme
        language = storage.language

        // Forward the VPN's changes so views observing the model redraw.
        vpn.objectWillChange.sink { [weak self] in self?.objectWillChange.send() }.store(in: &bag)
        NotificationCenter.default.publisher(for: .opsSessionEnded)
            .receive(on: RunLoop.main)
            .sink { [weak self] note in self?.sessionEnded(removed: note.userInfo?["removed"] as? Bool == true) }
            .store(in: &bag)

        Task { await loadConfig() }
        if phase == .main { Task { await enterMain(autoConnect: true) } }
    }

    var username: String { storage.username ?? "" }
    var provider: String { storage.authProvider ?? "password" }
    var selectedServer: ServerNode? { servers.first { $0.id == selectedServerId } }

    /// The lowest-latency server, else the least loaded one.
    var optimalServer: ServerNode? {
        let measured = servers.filter { (latency[$0.id] ?? -1) >= 0 }
        if let best = measured.min(by: { latency[$0.id]! < latency[$1.id]! }) { return best }
        return servers.min(by: { $0.load < $1.load })
    }

    // MARK: Auth

    func loadConfig() async {
        if let c = try? await api.config() { config = c }
    }

    func signIn(_ username: String, _ password: String) {
        run("signin") { try await self.finishSignIn(username: username.trimmingCharacters(in: .whitespaces), password: password, provider: "password") }
    }

    func signUp(_ username: String, _ password: String) {
        run("signup") {
            let creds = try await self.api.signup(username.trimmingCharacters(in: .whitespaces), password)
            try await self.finishSignIn(username: creds.username, password: creds.password, provider: "password")
        }
    }

    func apple() {
        run("apple") {
            let token = try await SocialSignIn.shared.appleIdToken()
            let creds = try await self.api.apple(idToken: token)
            try await self.finishSignIn(username: creds.username, password: creds.password, provider: "apple")
        }
    }

    func google() {
        run("google") {
            let code = try await SocialSignIn.shared.googleCode()
            let creds = try await self.api.exchange(code: code)
            try await self.finishSignIn(username: creds.username, password: creds.password, provider: "google")
        }
    }

    private func run(_ kind: String, _ block: @escaping () async throws -> Void) {
        guard busy == nil else { return }
        busy = kind
        authError = nil
        Task {
            do { try await block() }
            catch is SignInCancelled {}
            catch { authError = APIError.readable(error) }
            busy = nil
        }
    }

    private func finishSignIn(username: String, password: String, provider: String) async throws {
        let r = try await api.login(username, password)
        storage.accessToken = r.accessToken
        storage.refreshToken = r.refreshToken
        storage.username = r.user.username
        storage.vpnPassword = r.user.vpnPassword
        storage.authProvider = provider
        phase = .main
        await enterMain(autoConnect: false)
    }

    private func enterMain(autoConnect: Bool) async {
        async let s: Void = loadServers()
        async let m: Void = loadMe()
        _ = await (s, m)
        if autoConnect && connectOnLaunch && !vpn.state.isActive { connect() }
        pollTask?.cancel()
        pollTask = Task { [weak self] in
            var tick = 0
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 60_000_000_000)
                guard let self else { return }
                guard self.phase == .main else { continue }
                tick += 1
                // Notices a device removal or an expired account (the API ends the session).
                await self.loadMe()
                if tick % 5 == 0 { await self.loadServers() }
            }
        }
    }

    private func sessionEnded(removed: Bool) {
        guard phase == .main else { return }
        pollTask?.cancel()
        Task { await vpn.removeConfigurations() }
        me = nil
        devices = nil
        authError = removed ? T("err_device_removed") : T("err_not_signed_in")
        phase = .auth
    }

    func logout() {
        pollTask?.cancel()
        Task {
            await vpn.removeConfigurations()
            storage.clearAuth()
            me = nil
            devices = nil
            phase = .auth
        }
    }

    func deleteAccount() async -> String? {
        guard let user = storage.username, let pass = storage.vpnPassword else { return T("err_not_signed_in") }
        do {
            try await api.deleteAccount(username: user, password: pass)
        } catch {
            return APIError.readable(error)
        }
        pollTask?.cancel()
        await vpn.removeConfigurations()
        storage.clearAuth()
        me = nil
        devices = nil
        phase = .auth
        return nil
    }

    // MARK: Account

    func loadMe() async {
        if let m = try? await api.me() { me = m }
    }

    func loadDevices() async {
        devicesError = nil
        do {
            let r = try await api.devices()
            devices = r.devices.sorted {
                if ($0.current ?? false) != ($1.current ?? false) { return $0.current ?? false }
                return ($0.lastSeen ?? "") > ($1.lastSeen ?? "")
            }
        } catch {
            devicesError = APIError.readable(error)
        }
    }

    func removeDevice(_ id: String) async -> String? {
        do {
            try await api.removeDevice(id)
            devices = devices?.filter { $0.deviceId != id }
            return nil
        } catch {
            return APIError.readable(error)
        }
    }

    // MARK: Servers

    func loadServers() async {
        loadingServers = true
        defer { loadingServers = false }
        do {
            let list = try await api.servers()
            servers = list.filter { $0.supports(.wireguard) || $0.supports(.ikev2) }
            serversError = nil
            if selectedServer == nil { selectedServerId = nil }
            let measured = await Latency.measure(servers)
            latency.merge(measured) { _, new in new }
        } catch {
            if servers.isEmpty { serversError = APIError.readable(error) }
        }
    }

    func select(_ server: ServerNode) {
        let changed = server.id != selectedServerId
        selectedServerId = server.id
        storage.selectedServerId = server.id
        // Switching location while connected moves the tunnel to the new server.
        if changed && vpn.state.isActive { connect() }
    }

    func toggleFavorite(_ id: String) {
        if favorites.contains(id) { favorites.remove(id) } else { favorites.insert(id) }
        storage.favorites = favorites
    }

    // MARK: VPN

    func connect() {
        guard let server = selectedServer ?? optimalServer else { return }
        if selectedServerId == nil {
            selectedServerId = server.id
            storage.selectedServerId = server.id
        }
        let p = server.supports(proto) ? proto : (VPNProtocol.allCases.first { server.supports($0) } ?? proto)
        vpn.connect(server: server, protocol: p)
    }

    func disconnect() { vpn.disconnect() }

    func toggle() {
        vpn.state.isActive ? disconnect() : connect()
    }

    // MARK: Settings

    func setProtocol(_ p: VPNProtocol) {
        let changed = p != proto
        proto = p
        storage.protocolRaw = p.rawValue
        if changed && vpn.state.isActive { connect() }
    }

    func setKillSwitch(_ on: Bool) {
        killSwitch = on
        storage.killSwitch = on
        // The setting is part of the VPN configuration: apply it by reconnecting.
        if vpn.state.isActive { connect() }
    }

    func setConnectOnLaunch(_ on: Bool) {
        connectOnLaunch = on
        storage.connectOnLaunch = on
    }

    func setTheme(_ t: String) {
        theme = t
        storage.theme = t
    }

    func setLanguage(_ code: String) {
        language = code
        storage.language = code
        L10n.use(code)
        languageVersion += 1
    }

    func resetVpnSettings() {
        storage.resetVpnSettings()
        proto = VPNProtocol(rawValue: storage.protocolRaw) ?? .wireguard
        killSwitch = storage.killSwitch
        connectOnLaunch = storage.connectOnLaunch
    }

    var colorScheme: ColorScheme? {
        switch theme {
        case "light": return .light
        case "dark": return .dark
        default: return nil
        }
    }
}
