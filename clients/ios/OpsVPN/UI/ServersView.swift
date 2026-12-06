import SwiftUI

struct ServersView: View {
    @ObservedObject var coordinator: VPNCoordinator
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""

    private var filtered: [ServerNode] {
        if query.isEmpty { return coordinator.servers }
        return coordinator.servers.filter {
            $0.name.localizedCaseInsensitiveContains(query) ||
            $0.city.localizedCaseInsensitiveContains(query) ||
            $0.countryCode.localizedCaseInsensitiveContains(query)
        }
    }

    var body: some View {
        NavigationStack {
            ZStack {
                OpsTheme.bg.ignoresSafeArea()
                List(filtered) { server in
                    Button {
                        coordinator.selectedServer = server
                        KeychainStore.shared.selectedServerId = server.id
                        dismiss()
                    } label: {
                        HStack(spacing: 12) {
                            Text(server.flagEmoji)
                                .font(.title2)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 6)
                                .background(OpsTheme.surfaceElevated)
                                .cornerRadius(10)

                            VStack(alignment: .leading, spacing: 3) {
                                Text(server.name)
                                    .foregroundColor(OpsTheme.textPrimary)
                                    .font(.headline)
                                Text("\(server.city) • Load \(server.load)%")
                                    .foregroundColor(OpsTheme.textMuted)
                                    .font(.caption)
                            }
                            Spacer()
                            if coordinator.selectedServer?.id == server.id {
                                Image(systemName: "checkmark.circle.fill")
                                    .foregroundColor(OpsTheme.emerald)
                            }
                        }
                    }
                    .listRowBackground(OpsTheme.surface)
                }
                .scrollContentBackground(.hidden)
                .searchable(text: $query, prompt: "Search city or country")
            }
            .navigationTitle("Locations")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Refresh") {
                        Task { await coordinator.loadServers() }
                    }
                }
            }
        }
    }
}
