import SwiftUI

struct HomeView: View {
    @ObservedObject var coordinator: VPNCoordinator
    @Environment(\.scenePhase) private var scenePhase
    @State private var showServers = false
    @State private var showSettings = false
    @State private var pulse = false

    private var statusColor: Color {
        switch coordinator.state {
        case .connected: return OpsTheme.emerald
        case .connecting: return OpsTheme.amber
        case .error: return OpsTheme.danger
        case .disconnected: return OpsTheme.purple
        }
    }

    private var isActiveOrConnecting: Bool {
        switch coordinator.state {
        case .connected, .connecting: return true
        default: return false
        }
    }

    var body: some View {
        ZStack {
            OpsTheme.bg.ignoresSafeArea()

            VStack(spacing: 24) {
                HStack {
                    HStack(spacing: 10) {
                        OpsLockLogo(size: 32)
                        Text("OpsVPN")
                            .font(.title3.bold())
                            .foregroundColor(OpsTheme.textPrimary)
                    }
                    Spacer()
                    Button { showSettings = true } label: {
                        Image(systemName: "gearshape.fill")
                            .font(.title3)
                            .foregroundColor(OpsTheme.textMuted)
                    }
                }

                Spacer()

                Text(statusBadgeText)
                    .font(.caption.bold())
                    .padding(.horizontal, 14)
                    .padding(.vertical, 6)
                    .background(statusColor.opacity(0.18))
                    .foregroundColor(statusColor)
                    .clipShape(Capsule())

                ZStack {
                    Circle()
                        .fill(statusColor.opacity(0.15))
                        .frame(width: 210, height: 210)
                        .scaleEffect(pulse ? 1.08 : 0.96)
                        .animation(.easeInOut(duration: 1.5).repeatForever(autoreverses: true), value: pulse)

                    Button {
                        Task {
                            if isActiveOrConnecting {
                                await coordinator.disconnect()
                            } else {
                                await coordinator.connect()
                            }
                        }
                    } label: {
                        VStack(spacing: 8) {
                            Image(systemName: "power")
                                .font(.system(size: 44, weight: .bold))
                            Text(buttonLabel)
                                .font(.subheadline.bold())
                        }
                        .foregroundColor(.white)
                        .frame(width: 164, height: 164)
                        .background(
                            LinearGradient(
                                colors: isActiveOrConnecting && isConnected
                                    ? [OpsTheme.emerald, Color(red: 0.016, green: 0.47, blue: 0.34)]
                                    : [OpsTheme.purple, OpsTheme.purpleDeep],
                                startPoint: .top,
                                endPoint: .bottom
                            )
                        )
                        .clipShape(Circle())
                    }
                }

                if case .error(let msg) = coordinator.state {
                    Text(msg)
                        .font(.caption)
                        .foregroundColor(OpsTheme.danger)
                        .multilineTextAlignment(.center)
                }

                Spacer()

                Button { showServers = true } label: {
                    HStack(spacing: 14) {
                        if let server = coordinator.selectedServer {
                            Text(server.flagEmoji)
                                .font(.title2)
                        } else {
                            Image(systemName: "globe")
                                .font(.title2)
                                .foregroundColor(OpsTheme.purpleGlow)
                        }
                        VStack(alignment: .leading, spacing: 2) {
                            Text(coordinator.selectedServer?.name ?? "Select Location")
                                .font(.headline)
                                .foregroundColor(OpsTheme.textPrimary)
                            Text("\(coordinator.selectedProtocol.displayName) • Kill Switch \(coordinator.killSwitchEnabled ? "On" : "Off")")
                                .font(.caption)
                                .foregroundColor(OpsTheme.textMuted)
                        }
                        Spacer()
                        Image(systemName: "chevron.right")
                            .foregroundColor(OpsTheme.textMuted)
                    }
                    .padding(16)
                    .background(OpsTheme.surface)
                    .cornerRadius(18)
                }
            }
            .padding(20)
        }
        .onAppear {
            pulse = true
        }
        .task {
            while !Task.isCancelled {
                await coordinator.loadServers()
                try? await Task.sleep(nanoseconds: 5 * 60 * 1_000_000_000)
            }
        }
        .onChange(of: scenePhase) { phase in
            if phase == .active {
                Task { await coordinator.loadServers() }
            }
        }
        .sheet(isPresented: $showServers) {
            ServersView(coordinator: coordinator)
        }
        .sheet(isPresented: $showSettings) {
            SettingsView(coordinator: coordinator)
        }
    }

    private var isConnected: Bool {
        if case .connected = coordinator.state { return true }
        return false
    }

    private var statusBadgeText: String {
        switch coordinator.state {
        case .connected(let name, _): return "PROTECTED • \(name.uppercased())"
        case .connecting: return "CONNECTING..."
        case .error: return "ERROR"
        case .disconnected: return "NOT PROTECTED"
        }
    }

    private var buttonLabel: String {
        switch coordinator.state {
        case .connected: return "DISCONNECT"
        case .connecting: return "CANCEL"
        default: return "CONNECT"
        }
    }
}
