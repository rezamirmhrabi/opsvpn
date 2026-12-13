import AuthenticationServices
import SwiftUI

struct AuthView: View {
    @EnvironmentObject var model: AppModel
    @State private var form: FormKind?

    enum FormKind: Identifiable { case signIn, signUp; var id: Self { self } }

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                Spacer(minLength: 48)
                LogoMark(size: 84)
                Text(T("auth_headline"))
                    .font(.system(size: 30, weight: .bold))
                    .multilineTextAlignment(.center)
                    .foregroundStyle(Ops.text)
                    .padding(.top, 28)
                Text(T("auth_tagline"))
                    .font(.system(size: 15))
                    .multilineTextAlignment(.center)
                    .foregroundStyle(Ops.muted)
                    .padding(.top, 10)
                    .padding(.horizontal, 12)

                if model.config.signupEnabled && model.config.trialDays > 0 {
                    Text(L10n.plural("trial_offer", model.config.trialDays))
                        .font(.system(size: 14, weight: .medium))
                        .multilineTextAlignment(.center)
                        .foregroundStyle(Ops.accent)
                        .padding(14)
                        .frame(maxWidth: .infinity)
                        .background(Ops.soft)
                        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                        .padding(.top, 24)
                }

                if let err = model.authError, form == nil { ErrorBanner(text: err).padding(.top, 20) }

                VStack(spacing: 12) {
                    if model.config.apple.enabled {
                        SignInWithAppleButtonView { model.apple() }
                            .frame(height: 52)
                            .overlay { if model.busy == "apple" { ProgressView() } }
                    }
                    if model.config.google.enabled {
                        Button { model.google() } label: {
                            HStack(spacing: 10) {
                                if model.busy == "google" { ProgressView() } else { GoogleG().frame(width: 20, height: 20) }
                                Text(T("continue_google")).font(.system(size: 16, weight: .semibold))
                            }
                            .frame(maxWidth: .infinity, minHeight: 52)
                            .foregroundStyle(Ops.text)
                            .background(Ops.card)
                            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(Ops.line))
                        }
                        .disabled(model.busy != nil)
                    }
                    if model.config.signupEnabled {
                        PrimaryButton(title: T("signup_username")) { model.authError = nil; form = .signUp }
                    }
                }
                .padding(.top, 28)

                HStack(spacing: 4) {
                    Text(T("have_account")).foregroundStyle(Ops.muted)
                    Button(T("sign_in")) { model.authError = nil; form = .signIn }
                        .fontWeight(.semibold)
                        .foregroundStyle(Ops.accent)
                }
                .font(.system(size: 15))
                .padding(.top, 20)

                Text(T("terms_notice"))
                    .font(.system(size: 12))
                    .multilineTextAlignment(.center)
                    .foregroundStyle(Ops.muted)
                    .padding(.top, 28)
                Spacer(minLength: 24)
            }
            .padding(.horizontal, 24)
            .frame(maxWidth: 480)
            .frame(maxWidth: .infinity)
        }
        .sheet(item: $form) { kind in
            NavigationStack { CredentialsForm(kind: kind) }
                .environmentObject(model)
        }
        .task { await model.loadConfig() }
    }
}

/// Username and password: sign in, or create an account.
struct CredentialsForm: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    let kind: AuthView.FormKind

    @State private var username = ""
    @State private var password = ""
    @State private var password2 = ""
    @FocusState private var focus: Int?

    private var signUp: Bool { kind == .signUp }
    private var usernameOk: Bool { username.trimmingCharacters(in: .whitespaces).range(of: "^[A-Za-z0-9._-]{3,32}$", options: .regularExpression) != nil }
    private var valid: Bool {
        signUp ? usernameOk && password.count >= 8 && password == password2 : !username.isEmpty && !password.isEmpty
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text(signUp ? T("create_account_title") : T("welcome_back"))
                    .font(.system(size: 26, weight: .bold)).foregroundStyle(Ops.text)
                Text(signUp ? T("signup_desc") : T("signin_desc"))
                    .font(.system(size: 15)).foregroundStyle(Ops.muted)

                if let err = model.authError { ErrorBanner(text: err) }

                field(T("username"), text: $username, hint: signUp ? T("username_hint") : nil, secure: false, tag: 0)
                field(T("password"), text: $password, hint: signUp ? T("password_min") : nil, secure: true, tag: 1)
                if signUp {
                    field(T("repeat_password"), text: $password2, hint: nil, secure: true, tag: 2)
                    if !password2.isEmpty && password != password2 {
                        Text(T("passwords_mismatch")).font(.system(size: 13)).foregroundStyle(Ops.red)
                    }
                }

                PrimaryButton(title: signUp ? T("create_account") : T("sign_in"), busy: model.busy == (signUp ? "signup" : "signin"), enabled: valid) {
                    submit()
                }
                .padding(.top, 8)

                if !signUp && model.config.passwordReset {
                    Button(T("forgot_password")) { openURL(Config.website.appendingPathComponent("account")) }
                        .font(.system(size: 15, weight: .medium))
                        .foregroundStyle(Ops.accent)
                        .frame(maxWidth: .infinity)
                }
            }
            .padding(24)
        }
        .background(Ops.canvas.ignoresSafeArea())
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button(T("cancel")) { dismiss() } }
        }
        .onAppear { focus = 0 }
        .onChange(of: model.phase) { phase in if phase == .main { dismiss() } }
    }

    private func submit() {
        guard valid else { return }
        focus = nil
        if signUp { model.signUp(username, password) } else { model.signIn(username, password) }
    }

    @ViewBuilder
    private func field(_ title: String, text: Binding<String>, hint: String?, secure: Bool, tag: Int) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.system(size: 13, weight: .medium)).foregroundStyle(Ops.muted)
            Group {
                if secure {
                    SecureField("", text: text).textContentType(signUp ? .newPassword : .password)
                } else {
                    TextField("", text: text).textContentType(.username).keyboardType(.asciiCapable)
                }
            }
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .focused($focus, equals: tag)
            .submitLabel(tag == (signUp ? 2 : 1) ? .go : .next)
            .onSubmit { if tag == (signUp ? 2 : 1) { submit() } else { focus = tag + 1 } }
            .environment(\.layoutDirection, .leftToRight)
            .padding(.horizontal, 16)
            .frame(height: 52)
            .background(Ops.card)
            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(Ops.line))
            if let hint { Text(hint).font(.system(size: 12)).foregroundStyle(Ops.muted) }
        }
    }
}

/// Apple's own button (required look for Sign in with Apple).
struct SignInWithAppleButtonView: View {
    @Environment(\.colorScheme) private var scheme
    let action: () -> Void

    var body: some View {
        SignInWithAppleButton(.continue, onRequest: { _ in }, onCompletion: { _ in })
            .signInWithAppleButtonStyle(scheme == .dark ? .white : .black)
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            .allowsHitTesting(false)
            .overlay(Color.clear.contentShape(Rectangle()).onTapGesture(perform: action))
            .accessibilityAddTraits(.isButton)
            .accessibilityAction(.default, action)
    }
}

/// The four-colour Google "G".
struct GoogleG: View {
    var body: some View {
        Canvas { ctx, size in
            let r = min(size.width, size.height) / 2
            let c = CGPoint(x: size.width / 2, y: size.height / 2)
            let w = r * 0.36
            func arc(_ from: Double, _ to: Double, _ color: Color) {
                var p = Path()
                p.addArc(center: c, radius: r - w / 2, startAngle: .degrees(from), endAngle: .degrees(to), clockwise: false)
                ctx.stroke(p, with: .color(color), lineWidth: w)
            }
            arc(-40, 45, Color(hex: 0x4285F4))
            arc(45, 135, Color(hex: 0x34A853))
            arc(135, 215, Color(hex: 0xFBBC05))
            arc(215, 320, Color(hex: 0xEA4335))
            ctx.fill(Path(CGRect(x: c.x, y: c.y - w / 2, width: r, height: w)), with: .color(Color(hex: 0x4285F4)))
        }
    }
}
