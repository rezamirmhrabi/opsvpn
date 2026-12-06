import SwiftUI

struct LoginView: View {
    @State private var username = ""
    @State private var password = ""
    @State private var isLoading = false
    @State private var errorMessage: String?

    let onSuccess: () -> Void

    var body: some View {
        ZStack {
            OpsTheme.bg.ignoresSafeArea()

            VStack(spacing: 16) {
                Spacer()
                OpsLockLogo(size: 86)
                Text("OpsVPN")
                    .font(.system(size: 28, weight: .bold))
                    .foregroundColor(OpsTheme.textPrimary)
                Text("Multi-Protocol VPN for macOS • 30-Day Session")
                    .font(.caption)
                    .foregroundColor(OpsTheme.textMuted)

                Spacer().frame(height: 16)

                TextField("Username", text: $username)
                    .textFieldStyle(.plain)
                    .padding(12)
                    .background(OpsTheme.surface)
                    .foregroundColor(OpsTheme.textPrimary)
                    .cornerRadius(12)
                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(OpsTheme.surfaceElevated, lineWidth: 1))

                SecureField("Password", text: $password)
                    .textFieldStyle(.plain)
                    .padding(12)
                    .background(OpsTheme.surface)
                    .foregroundColor(OpsTheme.textPrimary)
                    .cornerRadius(12)
                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(OpsTheme.surfaceElevated, lineWidth: 1))
                    .onSubmit {
                        Task { await submit() }
                    }

                if let errorMessage {
                    Text(errorMessage)
                        .font(.caption)
                        .foregroundColor(OpsTheme.danger)
                        .multilineTextAlignment(.center)
                }

                Button {
                    Task { await submit() }
                } label: {
                    Group {
                        if isLoading {
                            ProgressView().controlSize(.small)
                        } else {
                            Text("Sign In (Keep Signed In 30 Days)")
                                .fontWeight(.semibold)
                        }
                    }
                    .frame(maxWidth: .infinity)
                    .frame(height: 44)
                    .background(LinearGradient(colors: [OpsTheme.purple, OpsTheme.purpleDeep], startPoint: .top, endPoint: .bottom))
                    .foregroundColor(OpsTheme.textPrimary)
                    .cornerRadius(12)
                }
                .buttonStyle(.plain)
                .disabled(isLoading || username.isEmpty || password.isEmpty)

                Spacer()
            }
            .padding(28)
        }
    }

    private func submit() async {
        isLoading = true
        errorMessage = nil
        do {
            _ = try await OpsAPIClient.shared.login(
                username: username.trimmingCharacters(in: .whitespaces),
                password: password
            )
            onSuccess()
        } catch {
            errorMessage = error.localizedDescription
        }
        isLoading = false
    }
}
