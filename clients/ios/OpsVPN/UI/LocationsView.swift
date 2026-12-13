import SwiftUI

struct LocationsView: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.dismiss) private var dismiss
    /// Set when shown as a sheet from the home screen.
    var onPicked: (() -> Void)?

    @State private var query = ""
    @State private var favoritesOnly = false
    @State private var byName = false

    private var list: [ServerNode] {
        var l = model.servers
        if favoritesOnly { l = l.filter { model.favorites.contains($0.id) } }
        let q = query.trimmingCharacters(in: .whitespaces)
        if !q.isEmpty {
            l = l.filter {
                $0.city.localizedCaseInsensitiveContains(q) || $0.name.localizedCaseInsensitiveContains(q)
                    || country($0).localizedCaseInsensitiveContains(q) || $0.countryCode.caseInsensitiveCompare(q) == .orderedSame
            }
        }
        if byName { return l.sorted { country($0) + $0.title < country($1) + $1.title } }
        return l.sorted { a, b in
            let x = model.latency[a.id] ?? -1, y = model.latency[b.id] ?? -1
            if (x < 0) != (y < 0) { return x >= 0 }
            return x == y ? a.load < b.load : x < y
        }
    }

    private func country(_ s: ServerNode) -> String {
        L10n.locale.localizedString(forRegionCode: s.countryCode) ?? s.countryCode
    }

    var body: some View {
        List {
            if !favoritesOnly, query.isEmpty, let best = model.optimalServer {
                Section {
                    row(best, optimal: true)
                }
            }
            Section {
                if model.servers.isEmpty {
                    if model.loadingServers {
                        HStack { ProgressView(); Text(T("loading_servers")).foregroundStyle(Ops.muted) }
                    } else if let err = model.serversError {
                        Text(err).foregroundStyle(Ops.red)
                    }
                } else if list.isEmpty {
                    Text(favoritesOnly && query.isEmpty ? T("favorites_empty") : T("no_match", query)).foregroundStyle(Ops.muted)
                } else {
                    ForEach(list) { row($0, optimal: false) }
                }
            } header: {
                Picker("", selection: $favoritesOnly) {
                    Text(T("all_locations")).tag(false)
                    Text(T("favorites")).tag(true)
                }
                .pickerStyle(.segmented)
                .textCase(nil)
                .padding(.bottom, 6)
            } footer: {
                if !model.servers.isEmpty { Text(L10n.plural("locations_count", model.servers.count)) }
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(Ops.canvas.ignoresSafeArea())
        .searchable(text: $query, prompt: T("search_hint"))
        .navigationTitle(T("locations"))
        .refreshable { await model.loadServers() }
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Menu {
                    Picker("", selection: $byName) {
                        Text(T("sort_latency")).tag(false)
                        Text(T("sort_name")).tag(true)
                    }
                    Button { Task { await model.loadServers() } } label: { Label(T("refresh"), systemImage: "arrow.clockwise") }
                } label: { Image(systemName: "arrow.up.arrow.down") }
            }
            if onPicked != nil {
                ToolbarItem(placement: .cancellationAction) { Button(T("back")) { dismiss() } }
            }
        }
        .task { if model.servers.isEmpty { await model.loadServers() } }
    }

    private func row(_ s: ServerNode, optimal: Bool) -> some View {
        let selected = !optimal && s.id == model.selectedServerId
        let ms = model.latency[s.id] ?? -1
        return HStack(spacing: 14) {
            Flag(code: s.countryCode, size: 36)
            VStack(alignment: .leading, spacing: 2) {
                Text(optimal ? T("optimal_location") : s.title).font(.system(size: 16, weight: .semibold)).foregroundStyle(Ops.text)
                Text(optimal ? T("fastest_for_you", s.title) : country(s) + (ms >= 0 ? " · \(L10n.number(ms)) ms" : ""))
                    .font(.system(size: 13)).foregroundStyle(Ops.muted)
            }
            Spacer()
            if selected { Image(systemName: "checkmark.circle.fill").foregroundStyle(Ops.teal).accessibilityLabel(T("selected")) }
            if !optimal {
                Button { model.toggleFavorite(s.id) } label: {
                    Image(systemName: model.favorites.contains(s.id) ? "star.fill" : "star")
                        .foregroundStyle(model.favorites.contains(s.id) ? Ops.amber : Ops.muted)
                }
                .buttonStyle(.borderless)
                .accessibilityLabel(T("favorite"))
            }
        }
        .contentShape(Rectangle())
        .onTapGesture {
            model.select(s)
            if !model.vpn.state.isActive && onPicked != nil { model.connect() }
            onPicked?()
        }
        .listRowBackground(Ops.card)
    }
}
