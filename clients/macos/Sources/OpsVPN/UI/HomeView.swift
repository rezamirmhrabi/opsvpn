import SwiftUI

struct HomeView: View {
    @ObservedObject var coordinator: MacVPNCoordinator
    @State private var showServers = false
    @State private var showSettings = false
    @State private var elapsedSeconds = 0
    @State private var timer: Timer?

    private var statusColor: Color {
        switch coordinator.state {
        case .connected: return OpsTheme.emerald
        case .connecting: return OpsTheme.amber
        case .error: return OpsTheme.danger
        case .needsApproval: return OpsTheme.amber
        case .disconnected: return OpsTheme.pink
        }
    }

    private var isConnected: Bool {
        if case .connected = coordinator.state { return true }
        return false
    }

    private var isBusyOrConnected: Bool {
        switch coordinator.state {
        case .connected, .connecting: return true
        default: return false
        }
    }

    var body: some View {
        ZStack {
            OpsTheme.bg.ignoresSafeArea()

            VStack(spacing: 18) {
                // Header
                HStack {
                    HStack(spacing: 10) {
                        OpsLockLogo(size: 34)
                        VStack(alignment: .leading, spacing: 1) {
                            Text("OpsVPN")
                                .font(.headline.bold())
                                .foregroundColor(OpsTheme.textPrimary)
                            Text("Session: \(coordinator.sessionDaysLeft)d left")
                                .font(.caption2)
                                .foregroundColor(OpsTheme.textMuted)
                        }
                    }
                    Spacer()
                    Button { showSettings = true } label: {
                        Image(systemName: "gearshape.fill")
                            .font(.title3)
                            .foregroundColor(OpsTheme.textMuted)
                            .padding(8)
                            .background(OpsTheme.surface)
                            .clipShape(Circle())
                    }
                    .buttonStyle(.plain)
                }

                Spacer()

                // Status pill
                Text(statusBadgeText)
                    .font(.caption.bold())
                    .padding(.horizontal, 14)
                    .padding(.vertical, 6)
                    .background(statusColor.opacity(0.18))
                    .foregroundColor(statusColor)
                    .clipShape(Capsule())

                // Connect Orb
                ZStack {
                    Circle()
                        .fill(statusColor.opacity(0.16))
                        .frame(width: 196, height: 196)

                    Button {
                        Task {
                            if isBusyOrConnected {
                                await coordinator.disconnect()
                            } else {
                                await coordinator.connect()
                            }
                        }
                    } label: {
                        VStack(spacing: 8) {
                            Image(systemName: "power")
                                .font(.system(size: 40, weight: .bold))
                            Text(buttonLabel)
                                .font(.subheadline.bold())
                        }
                        .foregroundColor(OpsTheme.textPrimary)
                        .frame(width: 156, height: 156)
                        .background(
                            LinearGradient(
                                colors: isConnected
                                    ? [OpsTheme.emerald, Color(red: 0.016, green: 0.47, blue: 0.34)]
                                    : [OpsTheme.purple, OpsTheme.purpleDeep],
                                startPoint: .top,
                                endPoint: .bottom
                            )
                        )
                        .clipShape(Circle())
                        .overlay(Circle().stroke(statusColor, lineWidth: 2))
                    }
                    .buttonStyle(.plain)
                }

                if case .needsApproval(let msg) = coordinator.state {
                    VStack(spacing: 10) {
                        HStack(alignment: .top, spacing: 10) {
                            Image(systemName: "checkmark.shield.fill")
                                .foregroundColor(OpsTheme.amber)
                                .font(.title3)
                            Text(msg)
                                .font(.caption)
                                .foregroundColor(OpsTheme.textPrimary)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        HStack(spacing: 10) {
                            Button("Open System Settings") { MacVPNCoordinator.openProfilesSettings() }
                                .buttonStyle(.borderedProminent)
                                .tint(OpsTheme.purple)
                            Button("Use WireGuard instead") {
                                Task {
                                    await coordinator.disconnect()
                                    coordinator.selectedProtocol = .wireguard
                                    SessionStore.shared.selectedProtocolRaw = OpsMacProtocol.wireguard.rawValue
                                    await coordinator.connect()
                                }
                            }
                            .buttonStyle(.bordered)
                        }
                        HStack(spacing: 6) {
                            ProgressView().controlSize(.small)
                            Text("Waiting for approval…")
                                .font(.caption2)
                                .foregroundColor(OpsTheme.textMuted)
                        }
                    }
                    .padding(14)
                    .background(OpsTheme.amber.opacity(0.10))
                    .cornerRadius(14)
                }

                if case .error(let msg) = coordinator.state {
                    Text(msg)
                        .font(.caption)
                        .foregroundColor(OpsTheme.danger)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 12)
                }

                // Live Throughput Row
                HStack(spacing: 12) {
                    StatBox(title: "Download", rate: formatRate(coordinator.stats.rxPerSec), total: formatBytes(coordinator.stats.rxBytes))
                    StatBox(title: "Upload", rate: formatRate(coordinator.stats.txPerSec), total: formatBytes(coordinator.stats.txBytes))
                }

                Spacer()

                // Location Picker Card
                Button { showServers = true } label: {
                    HStack(spacing: 12) {
                        Text(coordinator.selectedServer?.flagEmoji ?? "🌐")
                            .font(.title2)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(coordinator.selectedServer?.name ?? "Select Location")
                                .font(.subheadline.bold())
                                .foregroundColor(OpsTheme.textPrimary)
                            Text("\(coordinator.selectedProtocol.displayName) • Kill Switch \(coordinator.killSwitchEnabled ? "On" : "Off")")
                                .font(.caption)
                                .foregroundColor(OpsTheme.textMuted)
                        }
                        Spacer()
                        Image(systemName: "chevron.right")
                            .foregroundColor(OpsTheme.textMuted)
                    }
                    .padding(14)
                    .background(OpsTheme.surface)
                    .cornerRadius(16)
                    .overlay(RoundedRectangle(cornerRadius: 16).stroke(OpsTheme.surfaceElevated, lineWidth: 1))
                }
                .buttonStyle(.plain)
            }
            .padding(20)
        }
        .task {
            await coordinator.bootstrapSessionAndServers()
            // Periodic 5-minute server-list auto-refresh
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 5 * 60 * 1_000_000_000)
                await coordinator.loadServers()
            }
        }
        .onChange(of: coordinator.state) { newState in
            timer?.invalidate()
            if case .connected(_, let start) = newState {
                elapsedSeconds = 0
                timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { _ in
                    elapsedSeconds = Int(Date().timeIntervalSince(start))
                }
            } else {
                elapsedSeconds = 0
            }
        }
        .sheet(isPresented: $showServers) {
            ServersView(coordinator: coordinator)
        }
        .sheet(isPresented: $showSettings) {
            SettingsView(coordinator: coordinator)
        }
    }

    private var statusBadgeText: String {
        switch coordinator.state {
        case .connected: return "PROTECTED • \(formatDuration(elapsedSeconds))"
        case .connecting: return "CONNECTING..."
        case .error: return "ERROR"
        case .needsApproval: return "ONE-TIME SETUP"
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

    private func formatDuration(_ sec: Int) -> String {
        String(format: "%02d:%02d:%02d", sec / 3600, (sec % 3600) / 60, sec % 60)
    }

    private func formatRate(_ bps: UInt64) -> String {
        if bps >= 1_048_576 { return String(format: "%.1f MB/s", Double(bps) / 1_048_576.0) }
        if bps >= 1024 { return String(format: "%.0f KB/s", Double(bps) / 1024.0) }
        return "\(bps) B/s"
    }

    private func formatBytes(_ bytes: UInt64) -> String {
        if bytes >= 1_073_741_824 { return String(format: "%.2f GB", Double(bytes) / 1_073_741_824.0) }
        if bytes >= 1_048_576 { return String(format: "%.1f MB", Double(bytes) / 1_048_576.0) }
        if bytes >= 1024 { return String(format: "%.0f KB", Double(bytes) / 1024.0) }
        return "\(bytes) B"
    }
}

private struct StatBox: View {
    let title: String
    let rate: String
    let total: String

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title)
                .font(.caption2)
                .foregroundColor(OpsTheme.textMuted)
            Text(rate)
                .font(.subheadline.bold())
                .foregroundColor(OpsTheme.textPrimary)
            Text(total)
                .font(.caption2)
                .foregroundColor(OpsTheme.textMuted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(OpsTheme.surface)
        .cornerRadius(14)
    }
}
