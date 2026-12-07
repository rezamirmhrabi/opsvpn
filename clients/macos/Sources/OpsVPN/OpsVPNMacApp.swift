import AppKit
import SwiftUI

@main
struct OpsVPNMacApp: App {
    @StateObject private var coordinator = MacVPNCoordinator()
    @State private var isAuthenticated = SessionStore.shared.isSessionValid

    var body: some Scene {
        WindowGroup("OpsVPN") {
            Group {
                if isAuthenticated {
                    HomeView(coordinator: coordinator)
                } else {
                    LoginView {
                        isAuthenticated = true
                    }
                }
            }
            .frame(width: 420, height: 660)
            .preferredColorScheme(.dark)
            .onReceive(NotificationCenter.default.publisher(for: .opsMacDidLogout)) { _ in
                isAuthenticated = false
            }
        }
        .windowResizability(.contentSize)

        MenuBarExtra {
            MenuBarContent(coordinator: coordinator, isAuthenticated: $isAuthenticated)
        } label: {
            let connected: Bool = {
                if case .connected = coordinator.state { return true }
                return false
            }()
            Image(systemName: connected ? "lock.shield.fill" : "lock.shield")
        }
    }
}

private struct MenuBarContent: View {
    @ObservedObject var coordinator: MacVPNCoordinator
    @Binding var isAuthenticated: Bool

    var body: some View {
        VStack(alignment: .leading) {
            if isAuthenticated {
                Text(statusLine)
                    .font(.caption)
                Divider()
                Button(isConnectedOrConnecting ? "Disconnect" : "Connect (\(coordinator.selectedProtocol.displayName))") {
                    Task {
                        if isConnectedOrConnecting {
                            await coordinator.disconnect()
                        } else {
                            await coordinator.connect()
                        }
                    }
                }
            } else {
                Text("Sign in inside OpsVPN window")
            }
            Divider()
            Button("Open OpsVPN") {
                NSApp.activate(ignoringOtherApps: true)
            }
            Button("Quit") {
                Task {
                    await coordinator.disconnect()
                    NSApp.terminate(nil)
                }
            }
        }
    }

    private var isConnectedOrConnecting: Bool {
        switch coordinator.state {
        case .connected, .connecting: return true
        default: return false
        }
    }

    private var statusLine: String {
        switch coordinator.state {
        case .connected(let srv, _): return "Connected • \(srv)"
        case .connecting(let srv): return "Connecting • \(srv)"
        case .error(let msg): return "Error: \(msg)"
        case .needsApproval: return "Approve the VPN profile in System Settings"
        case .disconnected: return "Disconnected • \(coordinator.selectedServer?.name ?? "opsvpn.tech")"
        }
    }
}
