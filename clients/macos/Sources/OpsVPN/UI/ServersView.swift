import SwiftUI

struct ServersView: View {
    @ObservedObject var coordinator: MacVPNCoordinator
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
        VStack(spacing: 14) {
            HStack {
                Text("Locations")
                    .font(.title3.bold())
                    .foregroundColor(OpsTheme.textPrimary)
                Spacer()
                Button("Refresh") {
                    Task { await coordinator.loadServers() }
                }
                Button("Done") { dismiss() }
            }

            TextField("Search city or country", text: $query)
                .textFieldStyle(.plain)
                .padding(10)
                .background(OpsTheme.surface)
                .foregroundColor(OpsTheme.textPrimary)
                .cornerRadius(10)

            ScrollView {
                LazyVStack(spacing: 10) {
                    ForEach(filtered) { server in
                        let isSelected = coordinator.selectedServer?.id == server.id
                        Button {
                            coordinator.selectedServer = server
                            SessionStore.shared.selectedServerId = server.id
                            dismiss()
                        } label: {
                            HStack(spacing: 12) {
                                Text(server.flagEmoji)
                                    .font(.title2)
                                    .padding(8)
                                    .background(OpsTheme.surfaceElevated)
                                    .cornerRadius(10)

                                VStack(alignment: .leading, spacing: 2) {
                                    Text(server.name)
                                        .font(.headline)
                                        .foregroundColor(OpsTheme.textPrimary)
                                    Text("\(server.city) • Load \(server.load)% • \(server.protocols.joined(separator: " / "))")
                                        .font(.caption)
                                        .foregroundColor(OpsTheme.textMuted)
                                }
                                Spacer()
                                if isSelected {
                                    Image(systemName: "checkmark.circle.fill")
                                        .foregroundColor(OpsTheme.emerald)
                                }
                            }
                            .padding(12)
                            .background(isSelected ? OpsTheme.surfaceElevated : OpsTheme.surface)
                            .cornerRadius(14)
                            .overlay(
                                RoundedRectangle(cornerRadius: 14)
                                    .stroke(isSelected ? OpsTheme.pink : Color.clear, lineWidth: 1)
                            )
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
        .padding(20)
        .frame(width: 400, height: 520)
        .background(OpsTheme.bg)
    }
}
