package com.majotek.ritmya;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

/**
 * Vista principal de la app de Android: la de Capacitor con el plugin propio (RitmyaNativePlugin).
 *
 * - Atrás (botón o gesto, M9 del code review final): sin esto, Android cerraba la app desde cualquier pantalla. Se
 *   pregunta a la web (window.ritmyaBack, AppShell): «handled» = la web ya ha cerrado la hoja o ha vuelto; «exit» = está
 *   en la pestaña de inicio y se deja salir. Sin respuesta (pantallas sin el panel: acceso, onboarding…), se vuelve con el
 *   historial de la vista web y, si no hay a dónde volver, se sale como siempre.
 * - Respuestas HTTP de error (404, 500…): Capacitor cargaba la página de «Sin conexión» (errorPath) con cualquiera, y
 *   desde ahí volvía al inicio y perdía la pantalla. La web ya pinta su propia página de error (no encontrada, error del
 *   servidor) con sus botones: se deja verla. La página sin conexión sigue saliendo con los fallos de red de verdad
 *   (onReceivedError), como en iOS.
 * - Canal de notificaciones «Avisos» (L-A1): los push de FCM llegan a él (AndroidManifest y src/lib/push/fcm.ts) en
 *   lugar del «Miscellaneous» que crea Firebase.
 */
public class MainActivity extends BridgeActivity {

    /** Mismo id que default_notification_channel_id (AndroidManifest) y PUSH_CHANNEL_ID (src/lib/push/fcm.ts). */
    static final String PUSH_CHANNEL_ID = "ritmya_avisos";

    private static final String BACK_SCRIPT =
        "(function(){try{return typeof window.ritmyaBack==='function'?String(window.ritmyaBack()):'default'}catch(e){return 'default'}})()";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Los plugins locales se registran antes de crear el puente.
        registerPlugin(RitmyaNativePlugin.class);
        super.onCreate(savedInstanceState);
        Bridge bridge = getBridge();
        if (bridge != null) bridge.setWebViewClient(new RitmyaWebViewClient(bridge));
        createPushChannel();
        getOnBackPressedDispatcher().addCallback(this, backCallback);
    }

    private final OnBackPressedCallback backCallback = new OnBackPressedCallback(true) {
        @Override
        public void handleOnBackPressed() {
            WebView webView = getBridge() == null ? null : getBridge().getWebView();
            if (webView == null) {
                exitApp();
                return;
            }
            webView.evaluateJavascript(BACK_SCRIPT, (result) -> {
                String action = result == null ? "" : result.replace("\"", "");
                if ("handled".equals(action)) return;
                if (!"exit".equals(action) && webView.canGoBack()) {
                    webView.goBack();
                    return;
                }
                exitApp();
            });
        }
    };

    /** Lo que haría Android sin este callback (en Android 12+, deja la app en segundo plano sin cerrarla). */
    private void exitApp() {
        backCallback.setEnabled(false);
        getOnBackPressedDispatcher().onBackPressed();
        backCallback.setEnabled(true);
    }

    /** El de Capacitor salvo los errores HTTP, que se dejan a la web (ver arriba). */
    static class RitmyaWebViewClient extends BridgeWebViewClient {
        RitmyaWebViewClient(Bridge bridge) {
            super(bridge);
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse errorResponse) {
            // Sin super: es lo que cargaba errorPath. Ningún plugin de la app escucha este evento.
        }
    }

    private void createPushChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(
            PUSH_CHANNEL_ID,
            getString(R.string.push_channel_name),
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription(getString(R.string.push_channel_description));
        manager.createNotificationChannel(channel);
    }
}
