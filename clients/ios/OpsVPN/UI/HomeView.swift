import SwiftUI

struct HomeView: View {
    @EnvironmentObject var model: AppModel
    @State private var showLocations = false
    @State private var showProtocol = false

    private var state: VPNState { model.vpn.state }

    var body: some View {
        ScrollView {
            VStack(spacing: 18) {
                statusPill.padding(.top, 8)
                Text(headline)
                    .font(.system(size: 26, weight: .bold))
                    .foregroundStyle(Ops.text)
                    .multilineTextAlignment(.center)
                if case .failed(let msg) = state {
                    ErrorBanner(text: msg)
                } else {
                    Text(subline).font(.system(size: 15)).foregroundStyle(Ops.muted).multilineTextAlignment(.center)
                }

                ConnectButton(state: state) { model.toggle() }
                    .padding(.vertical, 8)
                    .disabled(model.servers.isEmpty && !state.isActive)

                if case .connected(let since) = state {
                    TimelineView(.periodic(from: .now, by: 1)) { ctx in
                        Text(Self.duration(ctx.date.timeIntervalSince(since)))
                            .font(.system(size: 17, weight: .semibold).monospacedDigit())
                            .foregroundStyle(Ops.text)
                    }
                    if model.vpn.activeProtocol == .wireguard { trafficRow }
                }

                locationCard
                protocolCard
                killSwitchCard
            }
            .padding(20)
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity)
        }
        .background(Ops.canvas.ignoresSafeArea())
        .navigationTitle("OpsVPN")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $showLocations) {
            NavigationStack { LocationsView(onPicked: { showLocations = false }) }.environmentObject(model)
        }
        .sheet(isPresented: $showProtocol) {
            NavigationStack { ProtocolView() }.environmentObject(model)
        }
        .refreshable { await model.loadServers() }
    }

    private var headline: String {
        switch state {
        case .connected: return T("headline_protected")
        case .connecting, .disconnecting: return T("headline_connecting")
        case .failed: return T("headline_failed")
        case .disconnected: return T("headline_unprotected")
        }
    }

    private var subline: String {
        switch state {
        case .connected: return T("tap_disconnect")
        case .connecting, .disconnecting: return T("tap_cancel")
        default: return T("ip_visible")
        }
    }

    private var statusPill: some View {
        let (text, color): (String, Color) = {
            switch state {
            case .connected: return (T("status_protected"), Ops.teal)
            case .connecting, .disconnecting: return (T("status_connecting"), Ops.amber)
            default: return (T("status_unprotected"), Ops.red)
            }
        }()
        return HStack(spacing: 8) {
            Circle().fill(color).frame(width: 8, height: 8)
            Text(text).font(.system(size: 13, weight: .semibold)).foregroundStyle(color)
        }
        .padding(.horizontal, 14).padding(.vertical, 7)
        .background(color.opacity(0.12))
        .clipShape(Capsule())
    }

    private var trafficRow: some View {
        HStack(spacing: 12) {
            stat(icon: "arrow.down", title: T("download"), value: L10n.bytes(model.vpn.traffic.rxRate) + "/s")
            stat(icon: "arrow.up", title: T("upload"), value: L10n.bytes(model.vpn.traffic.txRate) + "/s")
        }
    }

    private func stat(icon: String, title: String, value: String) -> some View {
        HStack(spacing: 10) {
            Image(systemName: icon).font(.system(size: 14, weight: .bold)).foregroundStyle(Ops.teal)
                .frame(width: 32, height: 32).background(Ops.teal.opacity(0.12)).clipShape(Circle())
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.system(size: 12)).foregroundStyle(Ops.muted)
                Text(value).font(.system(size: 15, weight: .semibold).monospacedDigit()).foregroundStyle(Ops.text)
                    .environment(\.layoutDirection, .leftToRight)
            }
            Spacer(minLength: 0)
        }
        .padding(14)
        .card()
    }

    private var locationCard: some View {
        Button { showLocations = true } label: {
            HStack(spacing: 14) {
                if let s = model.selectedServer ?? model.optimalServer {
                    Flag(code: s.countryCode, size: 42)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(s.title).font(.system(size: 16, weight: .semibold)).foregroundStyle(Ops.text)
                        Text(model.selectedServer == nil ? T("optimal_location") : L10n.locale.localizedString(forRegionCode: s.countryCode) ?? s.countryCode)
                            .font(.system(size: 13)).foregroundStyle(Ops.muted)
                    }
                } else {
                    Image(systemName: "globe").font(.system(size: 20)).foregroundStyle(Ops.muted)
                        .frame(width: 42, height: 42).background(Ops.soft).clipShape(Circle())
                    VStack(alignment: .leading, spacing: 3) {
                        Text(model.loadingServers ? T("loading_servers") : T("choose_location"))
                            .font(.system(size: 16, weight: .semibold)).foregroundStyle(Ops.text)
                        Text(model.serversError ?? T("tap_see_servers")).font(.system(size: 13)).foregroundStyle(Ops.muted)
                    }
                }
                Spacer()
                if let s = model.selectedServer ?? model.optimalServer, let ms = model.latency[s.id], ms >= 0 {
                    Text("\(L10n.number(ms)) ms").font(.system(size: 13, weight: .medium)).foregroundStyle(Ops.muted)
                }
                Image(systemName: "chevron.forward").font(.system(size: 13, weight: .semibold)).foregroundStyle(Ops.muted)
            }
            .padding(16)
            .card()
        }
        .buttonStyle(.plain)
    }

    private var protocolCard: some View {
        Button { showProtocol = true } label: {
            HStack(spacing: 14) {
                Image(systemName: "bolt.shield").font(.system(size: 18)).foregroundStyle(Ops.accent)
                    .frame(width: 42, height: 42).background(Ops.soft).clipShape(Circle())
                VStack(alignment: .leading, spacing: 3) {
                    Text(T("protocol")).font(.system(size: 13)).foregroundStyle(Ops.muted)
                    Text(model.proto.name).font(.system(size: 16, weight: .semibold)).foregroundStyle(Ops.text)
                }
                Spacer()
                Text(T("change")).font(.system(size: 14, weight: .medium)).foregroundStyle(Ops.accent)
            }
            .padding(16)
            .card()
        }
        .buttonStyle(.plain)
    }

    private var killSwitchCard: some View {
        Toggle(isOn: Binding(get: { model.killSwitch }, set: { model.setKillSwitch($0) })) {
            VStack(alignment: .leading, spacing: 3) {
                Text(T("kill_switch")).font(.system(size: 16, weight: .semibold)).foregroundStyle(Ops.text)
                Text(T("kill_switch_home_desc")).font(.system(size: 13)).foregroundStyle(Ops.muted)
            }
        }
        .tint(Ops.teal)
        .padding(16)
        .card()
    }

    static func duration(_ t: TimeInterval) -> String {
        let s = max(0, Int(t))
        return String(format: "%02d:%02d:%02d", s / 3600, (s / 60) % 60, s % 60)
    }
}

/// The big round connect button.
struct ConnectButton: View {
    let state: VPNState
    let action: () -> Void
    @State private var pulse = false

    private var color: Color {
        switch state {
        case .connected: return Ops.teal
        case .connecting, .disconnecting: return Ops.amber
        default: return Ops.plum
        }
    }

    var body: some View {
        Button(action: action) {
            ZStack {
                Circle().fill(color.opacity(0.10)).frame(width: 210, height: 210)
                    .scaleEffect(pulse ? 1.06 : 0.94)
                Circle().fill(color.opacity(0.18)).frame(width: 172, height: 172)
                Circle().fill(color).frame(width: 136, height: 136)
                    .shadow(color: color.opacity(0.45), radius: 18, y: 8)
                Image(systemName: "power").font(.system(size: 46, weight: .semibold)).foregroundStyle(.white)
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(state.isActive ? T("disconnect") : T("connect"))
        .onAppear { animate() }
        .onChange(of: state) { _ in animate() }
    }

    private func animate() {
        if case .connecting = state {
            withAnimation(.easeInOut(duration: 0.9).repeatForever(autoreverses: true)) { pulse = true }
        } else {
            withAnimation(.easeOut(duration: 0.3)) { pulse = false }
        }
    }
}
