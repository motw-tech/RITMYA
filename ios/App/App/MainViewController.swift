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

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        guard let webView = webView else { return }
        webView.allowsBackForwardNavigationGestures = true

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
