import AppKit
import SwiftUI

struct SettingsView: View {
    @ObservedObject var coordinator: MacVPNCoordinator
    @Environment(\.dismiss) private var dismiss
    @State private var copiedBrew = false

    private var tools: [(name: String, available: Bool, hint: String)] {
        MacPrivilegeHelper.toolStatusSummary()
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                HStack {
                    Text("Settings")
                        .font(.title3.bold())
                        .foregroundColor(OpsTheme.textPrimary)
                    Spacer()
                    Button("Done") { dismiss() }
                }

                Text("Protocol")
                    .font(.caption.bold())
                    .foregroundColor(OpsTheme.pink)

                VStack(spacing: 6) {
                    ForEach(OpsMacProtocol.allCases) { proto in
                        Button {
                            coordinator.selectedProtocol = proto
                            SessionStore.shared.selectedProtocolRaw = proto.rawValue
                        } label: {
                            HStack {
                                Image(systemName: coordinator.selectedProtocol == proto ? "largecircle.fill.circle" : "circle")
                                    .foregroundColor(coordinator.selectedProtocol == proto ? OpsTheme.pink : OpsTheme.textMuted)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(proto.displayName)
                                        .foregroundColor(OpsTheme.textPrimary)
                                        .font(.subheadline.bold())
                                    Text(proto.subtitle)
                                        .foregroundColor(OpsTheme.textMuted)
                                        .font(.caption)
                                }
                                Spacer()
                            }
                            .padding(10)
                            .background(coordinator.selectedProtocol == proto ? OpsTheme.surfaceElevated : Color.clear)
                            .cornerRadius(10)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(8)
                .background(OpsTheme.surface)
                .cornerRadius(14)

                Text("Security")
                    .font(.caption.bold())
                    .foregroundColor(OpsTheme.pink)

                VStack(alignment: .leading, spacing: 10) {
                    Toggle("Kill Switch (pfctl firewall lock)", isOn: $coordinator.killSwitchEnabled)
                        .onChange(of: coordinator.killSwitchEnabled) { val in
                            SessionStore.shared.killSwitchEnabled = val
                        }
                    Text("Private DNS: 10.99.0.1 (No-Log Unbound)")
                        .font(.caption)
                        .foregroundColor(OpsTheme.textMuted)
                }
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(OpsTheme.surface)
                .cornerRadius(14)

                Text("macOS Protocol Engines")
                    .font(.caption.bold())
                    .foregroundColor(OpsTheme.pink)

                VStack(alignment: .leading, spacing: 8) {
                    ForEach(tools, id: \.name) { item in
                        HStack {
                            Image(systemName: item.available ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                                .foregroundColor(item.available ? OpsTheme.emerald : OpsTheme.amber)
                            VStack(alignment: .leading, spacing: 1) {
                                Text(item.name)
                                    .font(.caption.bold())
                                    .foregroundColor(OpsTheme.textPrimary)
                                Text(item.available ? "Ready" : item.hint)
                                    .font(.caption2)
                                    .foregroundColor(OpsTheme.textMuted)
                            }
                            Spacer()
                        }
                    }

                    if tools.contains(where: { !$0.available }) {
                        Button(copiedBrew ? "Copied Brew Install Command!" : "Copy Homebrew Install Command") {
                            NSPasteboard.general.clearContents()
                            NSPasteboard.general.setString("brew install wireguard-tools openvpn openconnect", forType: .string)
                            copiedBrew = true
                        }
                        .font(.caption)
                    }
                }
                .padding(14)
                .background(OpsTheme.surface)
                .cornerRadius(14)

                Text("30-Day Session & Account")
                    .font(.caption.bold())
                    .foregroundColor(OpsTheme.pink)

                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(SessionStore.shared.username ?? "-")
                            .font(.subheadline.bold())
                            .foregroundColor(OpsTheme.textPrimary)
                        Text("Signed in • \(coordinator.sessionDaysLeft) days remaining")
                            .font(.caption)
                            .foregroundColor(OpsTheme.textMuted)
                    }
                    Spacer()
                    Button("Sign Out") {
                        Task {
                            await coordinator.disconnect()
                            SessionStore.shared.clearAuth()
                            NotificationCenter.default.post(name: .opsMacDidLogout, object: nil)
                            dismiss()
                        }
                    }
                    .foregroundColor(OpsTheme.danger)
                }
                .padding(14)
                .background(OpsTheme.surface)
                .cornerRadius(14)
            }
            .padding(20)
        }
        .frame(width: 420, height: 600)
        .background(OpsTheme.bg)
    }
}
