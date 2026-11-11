import UIKit
import WebKit
import Capacitor

/// Vista principal de la app: la de Capacitor con dos ayudas de navegación, porque la app no tiene barra de navegador.
/// - El gesto de iOS para volver atrás (deslizar desde el borde izquierdo).
/// - En el inicio de sesión de Apple (appleid.apple.com), un botón «Cancelar» que vuelve a la pantalla de entrada de
///   Ritmya. Ahí el gesto no sirve: atrás está la redirección de Supabase, que vuelve a mandar a Apple.
class MainViewController: CAPBridgeViewController {
    private static let signInURL = URL(string: "https://www.ritmya.com/entrar")!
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
}

/// Reenvía todo al delegado de navegación de Capacitor salvo los fallos que son cancelaciones (ver capacitorDidLoad).
final class NavigationDelegateProxy: NSObject, WKNavigationDelegate {
    private weak var target: WKNavigationDelegate?

    init(target: WKNavigationDelegate) {
        self.target = target
    }

    static func isCancellation(_ error: Error) -> Bool {
        let e = error as NSError
        // -999: navegación cancelada. WebKitErrorDomain 102: carga del marco interrumpida (la toma el sistema).
        return (e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled) || (e.domain == "WebKitErrorDomain" && e.code == 102)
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
