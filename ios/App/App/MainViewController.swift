import UIKit
import WebKit
import Capacitor
import AuthenticationServices

/// Vista principal de la app: la de Capacitor con dos ayudas de navegación, porque la app no tiene barra de navegador.
/// - El gesto de iOS para volver atrás (deslizar desde el borde izquierdo).
/// - En el inicio de sesión de Apple (appleid.apple.com), un botón «Cancelar» que vuelve a la pantalla de entrada de
///   Ritmya. Ahí el gesto no sirve: atrás está la redirección de Supabase, que vuelve a mandar a Apple.
/// Y abre el inicio de sesión con Google y Discord en ASWebAuthenticationSession (ver startAuthSession).
class MainViewController: CAPBridgeViewController, ASWebAuthenticationPresentationContextProviding {
    private static let signInURL = URL(string: "https://www.ritmya.com/entrar")!
    private static let siteHost = "www.ritmya.com"
    private static let supabaseHost = "brkvaeetcnmwcrurllfa.supabase.co"
    private static let callbackScheme = "ritmya"
    private static let authSessionProviders: Set<String> = ["google", "discord"]
    private var authSession: ASWebAuthenticationSession?
    private var urlObservation: NSKeyValueObservation?
    private let cancelButton = UIButton(type: .system)

    private var navigationProxy: NavigationDelegateProxy?

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        guard let webView = webView else { return }
        webView.allowsBackForwardNavigationGestures = true

        // Capacitor abre la página de «Sin conexión» con cualquier fallo de navegación, también con las cancelaciones.
        // En un iPhone con Apple ID, iOS toma el inicio de sesión de Apple (appleid.apple.com) y lo muestra en su hoja
        // nativa: cancela la navegación de la web (NSURLErrorCancelled, -999) y luego la continúa él. Si aquí se carga
        // la página de error, se corta el inicio de sesión. Las cancelaciones no son errores de red: se ignoran.
        if let original = webView.navigationDelegate {
            let proxy = NavigationDelegateProxy(target: original)
            proxy.interceptNavigation = { [weak self] url in self?.startAuthSessionIfNeeded(url) ?? false }
            navigationProxy = proxy
            webView.navigationDelegate = proxy
        }

        var config = UIButton.Configuration.filled()
        config.title = "Cancelar"
        config.image = UIImage(systemName: "chevron.left")
        config.imagePadding = 4
        config.cornerStyle = .capsule
        config.baseBackgroundColor = UIColor(white: 0.05, alpha: 0.9)
        config.baseForegroundColor = .white
        cancelButton.configuration = config
        cancelButton.accessibilityLabel = "Cancelar el inicio de sesión con Apple"
        cancelButton.isHidden = true
        cancelButton.translatesAutoresizingMaskIntoConstraints = false
        cancelButton.addTarget(self, action: #selector(cancelSignIn), for: .touchUpInside)
        view.addSubview(cancelButton)
        NSLayoutConstraint.activate([
            cancelButton.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 12),
            cancelButton.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor, constant: -12),
        ])

        urlObservation = webView.observe(\.url, options: [.initial, .new]) { [weak self] webView, _ in
            let onApple = webView.url?.host?.hasSuffix("appleid.apple.com") ?? false
            DispatchQueue.main.async { self?.cancelButton.isHidden = !onApple }
        }
    }

    @objc private func cancelSignIn() {
        cancelButton.isHidden = true
        webView?.load(URLRequest(url: Self.signInURL))
    }

    // MARK: - Google y Discord en ASWebAuthenticationSession

    /// Google bloquea OAuth en vistas web embebidas (disallowed_useragent). Desde la build 3, la web pide Google y
    /// Discord con `redirect_to` = https://www.ritmya.com/auth/app-callback, que redirige a ritmya://auth/callback.
    /// Aquí se corta la navegación a /auth/v1/authorize de Supabase y se abre en ASWebAuthenticationSession (Safari,
    /// con sus sesiones y llaves de acceso). Al volver, /auth/callback se carga en la vista web: el verificador PKCE
    /// está en su cookie. Devuelve true si la navegación se ha tomado (hay que cancelarla).
    private func startAuthSessionIfNeeded(_ url: URL) -> Bool {
        guard url.scheme == "https", url.host == Self.supabaseHost, url.path == "/auth/v1/authorize",
              let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
              let provider = items.first(where: { $0.name == "provider" })?.value,
              Self.authSessionProviders.contains(provider),
              let redirect = items.first(where: { $0.name == "redirect_to" })?.value.flatMap(URL.init(string:)),
              redirect.host == Self.siteHost, redirect.path == "/auth/app-callback"
        else { return false }
        if authSession != nil { return true } // ya hay una hoja abierta

        let session = ASWebAuthenticationSession(url: url, callbackURLScheme: Self.callbackScheme) { [weak self] callbackURL, error in
            DispatchQueue.main.async {
                guard let self = self else { return }
                self.authSession = nil
                if let callbackURL = callbackURL, let target = Self.webCallbackURL(from: callbackURL) {
                    self.webView?.load(URLRequest(url: target))
                } else {
                    // Cancelado (o fallo): se queda en la pantalla de entrada y la web vuelve a habilitar los botones.
                    if let error = error { CAPLog.print("ASWebAuthenticationSession: \(error.localizedDescription)") }
                    self.webView?.evaluateJavaScript("window.dispatchEvent(new Event('ritmya:auth-cancel'))", completionHandler: nil)
                }
            }
        }
        session.presentationContextProvider = self
        session.prefersEphemeralWebBrowserSession = false
        authSession = session
        if !session.start() {
            authSession = nil
            return false // si no se puede abrir, que siga el flujo normal de Capacitor
        }
        return true
    }

    /// ritmya://auth/callback?<query> → https://www.ritmya.com/auth/callback?<query> (la ruta valida los parámetros).
    static func webCallbackURL(from url: URL) -> URL? {
        guard url.scheme == callbackScheme, url.host == "auth", url.path == "/callback" else { return nil }
        var target = URLComponents()
        target.scheme = "https"
        target.host = siteHost
        target.path = "/auth/callback"
        target.percentEncodedQuery = URLComponents(url: url, resolvingAgainstBaseURL: false)?.percentEncodedQuery
        return target.url
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        view.window ?? ASPresentationAnchor()
    }
}

/// Reenvía todo al delegado de navegación de Capacitor salvo los fallos que son cancelaciones (ver capacitorDidLoad) y
/// las navegaciones del marco principal que toma `interceptNavigation` (Google y Discord, ver startAuthSessionIfNeeded).
final class NavigationDelegateProxy: NSObject, WKNavigationDelegate {
    private weak var target: WKNavigationDelegate?
    var interceptNavigation: ((URL) -> Bool)?

    init(target: WKNavigationDelegate) {
        self.target = target
    }

    static func isCancellation(_ error: Error) -> Bool {
        let e = error as NSError
        // -999: navegación cancelada. WebKitErrorDomain 102: carga del marco interrumpida (la toma el sistema).
        return (e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled) || (e.domain == "WebKitErrorDomain" && e.code == 102)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if navigationAction.targetFrame?.isMainFrame ?? true, let url = navigationAction.request.url, interceptNavigation?(url) == true {
            decisionHandler(.cancel)
            return
        }
        // Si Capacitor no lo implementa (no debería pasar), se permite.
        if target?.webView?(webView, decidePolicyFor: navigationAction, decisionHandler: decisionHandler) == nil {
            decisionHandler(.allow)
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if Self.isCancellation(error) { return }
        target?.webView?(webView, didFailProvisionalNavigation: navigation, withError: error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if Self.isCancellation(error) { return }
        target?.webView?(webView, didFail: navigation, withError: error)
    }

    override func responds(to aSelector: Selector!) -> Bool {
        super.responds(to: aSelector) || (target?.responds(to: aSelector) ?? false)
    }

    override func forwardingTarget(for aSelector: Selector!) -> Any? {
        if let target = target, target.responds(to: aSelector) { return target }
        return super.forwardingTarget(for: aSelector)
    }
}
