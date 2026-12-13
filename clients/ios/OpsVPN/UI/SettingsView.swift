import SwiftUI

struct SettingsView: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.openURL) private var openURL
    @State private var confirmLogout = false

    var body: some View {
        List {
            Section {
                NavigationLink { AccountView() } label: {
                    HStack(spacing: 14) {
                        Text(String(model.username.prefix(1)).uppercased())
                            .font(.system(size: 18, weight: .bold)).foregroundStyle(.white)
                            .frame(width: 44, height: 44).background(Ops.plum).clipShape(Circle())
                        VStack(alignment: .leading, spacing: 2) {
                            Text(model.username).font(.system(size: 16, weight: .semibold)).foregroundStyle(Ops.text)
                                .environment(\.layoutDirection, .leftToRight)
                            Text(planLine).font(.system(size: 13)).foregroundStyle(Ops.muted)
                        }
                    }
                }
            }

            Section(T("preferences")) {
                NavigationLink { VpnSettingsView() } label: { row("shield", T("vpn_settings"), T("vpn_settings_desc")) }
                NavigationLink { AppSettingsView() } label: { row("paintbrush", T("app_settings"), T("app_settings_desc")) }
            }

            Section(T("support")) {
                Button { openURL(Config.website.appendingPathComponent("help")) } label: { row("questionmark.circle", T("help_center"), nil) }
                Button { openURL(URL(string: "mailto:support@opsvpn.live")!) } label: { row("envelope", T("contact_support"), nil) }
                Button { openURL(Config.website.appendingPathComponent("privacy")) } label: { row("hand.raised", T("privacy_policy"), nil) }
            }

            Section {
                Button(role: .destructive) { confirmLogout = true } label: {
                    Label(T("log_out"), systemImage: "rectangle.portrait.and.arrow.right")
                }
            } footer: {
                Text(T("version_line_ios", Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""))
                    .frame(maxWidth: .infinity).padding(.top, 12)
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(Ops.canvas.ignoresSafeArea())
        .navigationTitle(T("settings"))
        .confirmationDialog(T("log_out_q"), isPresented: $confirmLogout, titleVisibility: .visible) {
            Button(T("log_out"), role: .destructive) { model.logout() }
            Button(T("cancel"), role: .cancel) {}
        } message: { Text(T("log_out_desc")) }
    }

    private var planLine: String {
        guard let me = model.me else { return T("loading") }
        guard let exp = me.accountExpiresAt, let d = L10n.parseISO(exp) else { return T("active_no_expiry") }
        return d < Date() ? T("expired_on", L10n.date(exp)) : T("active_till", L10n.date(exp))
    }

    private func row(_ icon: String, _ title: String, _ detail: String?) -> some View {
        HStack(spacing: 14) {
            Image(systemName: icon).foregroundStyle(Ops.accent).frame(width: 24)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).foregroundStyle(Ops.text)
                if let detail { Text(detail).font(.system(size: 13)).foregroundStyle(Ops.muted) }
            }
        }
    }
}

// MARK: - Account

struct AccountView: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.openURL) private var openURL
    @State private var confirmDelete = false
    @State private var deleting = false
    @State private var error: String?

    var body: some View {
        List {
            Section {
                info(T("username"), model.username, ltr: true)
                Text(T("signed_in_with", providerName)).foregroundStyle(Ops.muted)
            }
            Section(T("plan")) {
                info(T("plan"), status)
                if let me = model.me {
                    info(T("devices"), L10n.plural("devices_count", me.maxDevices))
                    if me.createdAt != nil { info(T("member_since"), L10n.date(me.createdAt)) }
                }
                Button { openURL(Config.website.appendingPathComponent("account")) } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(T("manage_account")).foregroundStyle(Ops.accent)
                        Text(T("manage_account_desc")).font(.system(size: 13)).foregroundStyle(Ops.muted)
                    }
                }
            }
            Section {
                NavigationLink { DevicesView() } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(T("devices")).foregroundStyle(Ops.text)
                        Text(T("devices_manage_desc")).font(.system(size: 13)).foregroundStyle(Ops.muted)
                    }
                }
            }
            Section {
                Button(role: .destructive) { confirmDelete = true } label: {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(deleting ? T("deleting") : T("delete_account"))
                            Text(T("delete_account_desc")).font(.system(size: 13)).foregroundStyle(Ops.muted)
                        }
                        if deleting { Spacer(); ProgressView() }
                    }
                }
                .disabled(deleting)
                if let error { Text(error).foregroundStyle(Ops.red) }
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(Ops.canvas.ignoresSafeArea())
        .navigationTitle(T("account"))
        .task { await model.loadMe() }
        .alert(T("delete_q"), isPresented: $confirmDelete) {
            Button(T("delete"), role: .destructive) {
                deleting = true
                Task {
                    error = await model.deleteAccount()
                    deleting = false
                }
            }
            Button(T("cancel"), role: .cancel) {}
        } message: { Text(T("delete_desc")) }
    }

    private var providerName: String {
        switch model.provider {
        case "google": return T("provider_google")
        case "apple": return T("provider_apple")
        default: return T("provider_password")
        }
    }

    private var status: String {
        guard let me = model.me else { return T("loading") }
        guard let exp = me.accountExpiresAt, let d = L10n.parseISO(exp) else { return T("active_no_expiry") }
        return d < Date() ? T("expired_on", L10n.date(exp)) : T("active_till", L10n.date(exp))
    }

    private func info(_ title: String, _ value: String, ltr: Bool = false) -> some View {
        HStack {
            Text(title).foregroundStyle(Ops.muted)
            Spacer()
            Text(value).foregroundStyle(Ops.text).environment(\.layoutDirection, ltr ? .leftToRight : L10n.layoutDirection)
        }
    }
}

// MARK: - Devices

struct DevicesView: View {
    @EnvironmentObject var model: AppModel
    @State private var removing: AccountDevice?
    @State private var error: String?

    var body: some View {
        List {
            if let err = model.devicesError ?? error { Text(err).foregroundStyle(Ops.red) }
            if let devices = model.devices {
                ForEach(devices) { d in
                    HStack(spacing: 14) {
                        Image(systemName: icon(d.platform)).foregroundStyle(Ops.accent).frame(width: 28)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(d.name?.isEmpty == false ? d.name! : T("device_unknown")).foregroundStyle(Ops.text)
                            Text(d.current == true ? T("this_device") : T("last_active", L10n.date(d.lastSeen)))
                                .font(.system(size: 13)).foregroundStyle(d.current == true ? Ops.teal : Ops.muted)
                        }
                        Spacer()
                        if d.current != true {
                            Button(T("remove_device"), role: .destructive) { removing = d }.buttonStyle(.borderless)
                        }
                    }
                }
                if devices.filter({ $0.current != true }).isEmpty {
                    Text(T("no_other_devices")).foregroundStyle(Ops.muted)
                }
            } else if model.devicesError == nil {
                HStack { ProgressView(); Text(T("loading")).foregroundStyle(Ops.muted) }
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(Ops.canvas.ignoresSafeArea())
        .navigationTitle(T("devices"))
        .task { await model.loadDevices() }
        .refreshable { await model.loadDevices() }
        .alert(T("remove_device_q"), isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } })) {
            Button(T("remove_device"), role: .destructive) {
                if let d = removing { Task { error = await model.removeDevice(d.deviceId) } }
                removing = nil
            }
            Button(T("cancel"), role: .cancel) { removing = nil }
        } message: {
            Text(T("remove_device_desc", removing?.name ?? T("device_unknown")))
        }
    }

    private func icon(_ platform: String?) -> String {
        switch platform {
        case "ios", "android": return "iphone"
        case "windows", "macos": return "laptopcomputer"
        case "browser", "chrome", "firefox": return "globe"
        default: return "desktopcomputer"
        }
    }
}

// MARK: - VPN settings

struct VpnSettingsView: View {
    @EnvironmentObject var model: AppModel
    @State private var confirmReset = false

    var body: some View {
        List {
            Section(T("connection")) {
                NavigationLink { ProtocolView() } label: {
                    HStack { Text(T("vpn_protocol")); Spacer(); Text(model.proto.name).foregroundStyle(Ops.muted) }
                }
                Toggle(isOn: Binding(get: { model.killSwitch }, set: { model.setKillSwitch($0) })) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(T("kill_switch"))
                        Text(T("kill_switch_ios_desc")).font(.system(size: 13)).foregroundStyle(Ops.muted)
                    }
                }
            }
            Section(T("automation")) {
                Toggle(isOn: Binding(get: { model.connectOnLaunch }, set: { model.setConnectOnLaunch($0) })) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(T("connect_on_launch"))
                        Text(T("connect_on_launch_desc")).font(.system(size: 13)).foregroundStyle(Ops.muted)
                    }
                }
            }
            Section {
                Button(T("reset_vpn"), role: .destructive) { confirmReset = true }
            }
        }
        .tint(Ops.teal)
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(Ops.canvas.ignoresSafeArea())
        .navigationTitle(T("vpn_settings"))
        .alert(T("reset_vpn_q"), isPresented: $confirmReset) {
            Button(T("reset"), role: .destructive) { model.resetVpnSettings() }
            Button(T("cancel"), role: .cancel) {}
        } message: { Text(T("reset_vpn_desc")) }
    }
}

struct ProtocolView: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        List {
            Section {
                ForEach(VPNProtocol.allCases) { p in
                    Button {
                        model.setProtocol(p)
                        dismiss()
                    } label: {
                        HStack(alignment: .top, spacing: 14) {
                            Image(systemName: model.proto == p ? "largecircle.fill.circle" : "circle")
                                .foregroundStyle(model.proto == p ? Ops.accent : Ops.muted)
                            VStack(alignment: .leading, spacing: 4) {
                                HStack(spacing: 8) {
                                    Text(p.name).font(.system(size: 16, weight: .semibold)).foregroundStyle(Ops.text)
                                    Text(p == .wireguard ? T("recommended") : p.tag)
                                        .font(.system(size: 11, weight: .semibold)).foregroundStyle(Ops.accent)
                                        .padding(.horizontal, 8).padding(.vertical, 3).background(Ops.soft).clipShape(Capsule())
                                }
                                Text(p.detail).font(.system(size: 13)).foregroundStyle(Ops.muted)
                            }
                        }
                    }
                }
            } footer: { Text(T("protocol_switch_note")) }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(Ops.canvas.ignoresSafeArea())
        .navigationTitle(T("vpn_protocol"))
    }
}

// MARK: - App settings

struct AppSettingsView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        List {
            Section(T("appearance")) {
                Picker(T("appearance"), selection: Binding(get: { model.theme }, set: { model.setTheme($0) })) {
                    Text(T("theme_system")).tag("system")
                    Text(T("theme_light")).tag("light")
                    Text(T("theme_dark")).tag("dark")
                }
                .pickerStyle(.inline)
                .labelsHidden()
            }
            Section(T("language")) {
                Picker(T("language"), selection: Binding(get: { model.language }, set: { model.setLanguage($0) })) {
                    Text(T("lang_system")).tag("")
                    ForEach(L10n.languages, id: \.code) { Text($0.name).tag($0.code) }
                }
                .pickerStyle(.inline)
                .labelsHidden()
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(Ops.canvas.ignoresSafeArea())
        .navigationTitle(T("app_settings"))
    }
}
