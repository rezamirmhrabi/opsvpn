import SwiftUI

@main
struct OpsVPNApp: App {
    @StateObject private var coordinator = VPNCoordinator()
    @State private var isAuthenticated = KeychainStore.shared.accessToken != nil

    var body: some Scene {
        WindowGroup {
            Group {
                if isAuthenticated {
                    HomeView(coordinator: coordinator)
                } else {
                    LoginView {
                        isAuthenticated = true
                    }
                }
            }
            .preferredColorScheme(.dark)
            .onReceive(NotificationCenter.default.publisher(for: .opsVpnDidLogout)) { _ in
                isAuthenticated = false
            }
        }
    }
}
