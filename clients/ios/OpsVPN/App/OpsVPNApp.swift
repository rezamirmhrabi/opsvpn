import SwiftUI

@main
struct OpsVPNApp: App {
    @StateObject private var model = AppModel()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(model)
                .environment(\.layoutDirection, L10n.layoutDirection)
                .environment(\.locale, L10n.locale)
                .preferredColorScheme(model.colorScheme)
                .tint(Ops.accent)
                .id(model.languageVersion)
        }
    }
}

struct RootView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        ZStack {
            Ops.canvas.ignoresSafeArea()
            switch model.phase {
            case .auth: AuthView().transition(.opacity)
            case .main: MainTabs().transition(.opacity)
            }
        }
        .animation(.easeInOut(duration: 0.25), value: model.phase)
    }
}

struct MainTabs: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        TabView {
            NavigationStack { HomeView() }
                .tabItem { Label(T("tab_vpn"), systemImage: "shield.lefthalf.filled") }
            NavigationStack { LocationsView() }
                .tabItem { Label(T("locations"), systemImage: "globe") }
            NavigationStack { SettingsView() }
                .tabItem { Label(T("settings"), systemImage: "gearshape") }
        }
    }
}
