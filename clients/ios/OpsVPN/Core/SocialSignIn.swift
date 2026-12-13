import AuthenticationServices
import Foundation
import UIKit

struct SignInCancelled: Error {}

/// Sign in with Apple (native) and Google (the panel's web flow in a secure browser sheet).
/// Not actor-isolated: AuthenticationServices calls the delegates on the main thread.
final class SocialSignIn: NSObject {
    static let shared = SocialSignIn()

    private var appleContinuation: CheckedContinuation<String, Error>?
    private var webSession: ASWebAuthenticationSession?
    private var anchor: ASPresentationAnchor?

    // MARK: Apple: returns the identity token; the panel checks it (its audience is this app's bundle id).

    @MainActor
    func appleIdToken() async throws -> String {
        anchor = Self.keyWindow()
        let request = ASAuthorizationAppleIDProvider().createRequest()
        request.requestedScopes = [.email]
        let controller = ASAuthorizationController(authorizationRequests: [request])
        controller.delegate = self
        controller.presentationContextProvider = self
        return try await withCheckedThrowingContinuation { cont in
            appleContinuation?.resume(throwing: SignInCancelled())
            appleContinuation = cont
            controller.performRequests()
        }
    }

    // MARK: Google: the panel signs in with Google and returns opsvpn://auth?code=…

    @MainActor
    func googleCode() async throws -> String {
        anchor = Self.keyWindow()
        let start = Config.panelBase.appendingPathComponent("auth/google/start")
        return try await withCheckedThrowingContinuation { cont in
            let session = ASWebAuthenticationSession(url: start, callbackURLScheme: "opsvpn") { url, error in
                if let error {
                    let cancelled = (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin
                    cont.resume(throwing: cancelled ? SignInCancelled() : error)
                    return
                }
                let items = url.flatMap { URLComponents(url: $0, resolvingAgainstBaseURL: false)?.queryItems } ?? []
                if let code = items.first(where: { $0.name == "code" })?.value, !code.isEmpty {
                    cont.resume(returning: code)
                } else if items.first(where: { $0.name == "error" })?.value == "cancelled" {
                    cont.resume(throwing: SignInCancelled())
                } else {
                    cont.resume(throwing: APIError(status: 0, message: T("err_generic")))
                }
            }
            session.presentationContextProvider = self
            session.prefersEphemeralWebBrowserSession = true
            webSession = session
            if !session.start() { cont.resume(throwing: APIError(status: 0, message: T("err_google_unavailable"))) }
        }
    }
}

extension SocialSignIn: ASAuthorizationControllerDelegate {
    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        let token = (authorization.credential as? ASAuthorizationAppleIDCredential)?.identityToken.flatMap { String(data: $0, encoding: .utf8) }
        if let token { appleContinuation?.resume(returning: token) }
        else { appleContinuation?.resume(throwing: APIError(status: 0, message: T("err_apple_failed"))) }
        appleContinuation = nil
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        let cancelled = (error as? ASAuthorizationError)?.code == .canceled
        appleContinuation?.resume(throwing: cancelled ? SignInCancelled() : APIError(status: 0, message: T("err_apple_failed")))
        appleContinuation = nil
    }
}

extension SocialSignIn: ASAuthorizationControllerPresentationContextProviding, ASWebAuthenticationPresentationContextProviding {
    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        anchor ?? ASPresentationAnchor()
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        anchor ?? ASPresentationAnchor()
    }

    @MainActor
    fileprivate static func keyWindow() -> UIWindow {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.flatMap(\.windows).first(where: \.isKeyWindow) ?? scenes.first?.windows.first ?? UIWindow()
    }
}
