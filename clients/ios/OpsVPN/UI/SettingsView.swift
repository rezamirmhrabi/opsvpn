import SwiftUI

struct SettingsView: View {
    @ObservedObject var coordinator: VPNCoordinator
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ZStack {
                OpsTheme.bg.ignoresSafeArea()
                Form {
                    Section("Protocol") {
                        ForEach(OpsProtocol.allCases) { proto in
                            Button {
                                coordinator.selectedProtocol = proto
                                KeychainStore.shared.selectedProtocolRaw = proto.rawValue
                            } label: {
                                HStack {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(proto.displayName)
                                            .foregroundColor(OpsTheme.textPrimary)
                                        Text(proto.subtitle)
                                            .font(.caption)
                                            .foregroundColor(OpsTheme.textMuted)
                                    }
                                    Spacer()
                                    if coordinator.selectedProtocol == proto {
                                        Image(systemName: "checkmark")
                                            .foregroundColor(OpsTheme.purpleGlow)
                                    }
                                }
                            }
                            .listRowBackground(OpsTheme.surface)
                        }
                    }

                    Section("Security") {
                        Toggle("Kill Switch (includeAllNetworks)", isOn: $coordinator.killSwitchEnabled)
                            .onChange(of: coordinator.killSwitchEnabled) { val in
                                KeychainStore.shared.killSwitchEnabled = val
                            }
                            .listRowBackground(OpsTheme.surface)
                    }

                    Section("Account") {
                        HStack {
                            Text("Username")
                            Spacer()
                            Text(KeychainStore.shared.username ?? "-")
                                .foregroundColor(OpsTheme.textMuted)
                        }
                        .listRowBackground(OpsTheme.surface)

                        Button("Sign Out", role: .destructive) {
                            Task {
                                await coordinator.disconnect()
                                KeychainStore.shared.clearAuth()
                                NotificationCenter.default.post(name: .opsVpnDidLogout, object: nil)
                                dismiss()
                            }
                        }
                        .listRowBackground(OpsTheme.surface)
                    }
                }
                .scrollContentBackground(.hidden)
            }
            .navigationTitle("Settings")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Done") { dismiss() }
                }
            }
        }
    }
}

extension Notification.Name {
    static let opsVpnDidLogout = Notification.Name("opsVpnDidLogout")
}
