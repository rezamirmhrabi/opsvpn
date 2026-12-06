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

            VStack(spacing: 18) {
                Spacer()
                OpsLockLogo(size: 84)
                Text("OpsVPN")
                    .font(.system(size: 30, weight: .bold))
                    .foregroundColor(OpsTheme.textPrimary)
                Text("Private No-Log Multi-Protocol VPN")
                    .font(.subheadline)
                    .foregroundColor(OpsTheme.textMuted)

                Spacer().frame(height: 18)

                TextField("Username", text: $username)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .padding()
                    .background(OpsTheme.surface)
                    .foregroundColor(OpsTheme.textPrimary)
                    .cornerRadius(14)

                SecureField("Password", text: $password)
                    .padding()
                    .background(OpsTheme.surface)
                    .foregroundColor(OpsTheme.textPrimary)
                    .cornerRadius(14)

                if let errorMessage {
                    Text(errorMessage)
                        .font(.caption)
                        .foregroundColor(OpsTheme.danger)
                }

                Button {
                    Task { await submit() }
                } label: {
                    Group {
                        if isLoading {
                            ProgressView().tint(.white)
                        } else {
                            Text("Sign In").fontWeight(.semibold)
                        }
                    }
                    .frame(maxWidth: .infinity)
                    .frame(height: 52)
                    .background(OpsTheme.purple)
                    .foregroundColor(.white)
                    .cornerRadius(14)
                }
                .disabled(isLoading || username.isEmpty || password.isEmpty)

                Spacer()
            }
            .padding(24)
        }
    }

    private func submit() async {
        isLoading = true
        errorMessage = nil
        do {
            let res = try await OpsAPIClient.shared.login(
                username: username.trimmingCharacters(in: .whitespaces),
                password: password
            )
            KeychainStore.shared.accessToken = res.accessToken
            KeychainStore.shared.refreshToken = res.refreshToken
            KeychainStore.shared.sessionExpiresAt = res.expiresAt
            KeychainStore.shared.username = res.user.username
            KeychainStore.shared.vpnPassword = res.user.vpnPassword
            onSuccess()
        } catch {
            errorMessage = error.localizedDescription
        }
        isLoading = false
    }
}
