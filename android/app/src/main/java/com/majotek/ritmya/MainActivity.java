package com.majotek.ritmya;

import android.app.DownloadManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import org.json.JSONObject;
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
 * - Descargas (UI-5, protocolo 7): el WebView no descarga nada por sí solo. CSV, facturas y vídeos van al gestor de
 *   descargas de Android (notificación y carpeta Descargas) con las cookies de la sesión si son de la web.
 * - Sin conexión (protocolo 7): se recuerda la última página de la web que cargó bien y se le pasa a la página «Sin
 *   conexión» (capacitor/www/index.html, window.ritmyaResume) para volver ahí al reintentar, no al inicio.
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
        if (bridge != null) {
            bridge.setWebViewClient(new RitmyaWebViewClient(bridge));
            bridge.getWebView().setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) ->
                startDownload(url, userAgent, contentDisposition, mimeType));
        }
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

    static final String SITE_HOST = "www.ritmya.com";

    /** Al gestor de descargas. Con cookies solo si es de la web (la sesión); los enlaces firmados de Supabase no las necesitan. */
    private void startDownload(String url, String userAgent, String contentDisposition, String mimeType) {
        try {
            Uri uri = Uri.parse(url);
            if (!"https".equals(uri.getScheme())) return;
            String name = URLUtil.guessFileName(url, contentDisposition, mimeType);
            DownloadManager.Request request = new DownloadManager.Request(uri);
            if (SITE_HOST.equals(uri.getHost())) {
                String cookies = CookieManager.getInstance().getCookie(url);
                if (cookies != null) request.addRequestHeader("Cookie", cookies);
            }
            if (userAgent != null) request.addRequestHeader("User-Agent", userAgent);
            if (mimeType != null && !mimeType.isEmpty()) request.setMimeType(mimeType);
            request.setTitle(name);
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            // Android 10+: Descargas sin permisos. Antes, la carpeta de la app (escribir en Descargas pediría permiso).
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            } else {
                request.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, name);
            }
            DownloadManager manager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
            if (manager == null) throw new IllegalStateException("Sin gestor de descargas");
            manager.enqueue(request);
            Toast.makeText(this, getString(R.string.download_started, name), Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            Toast.makeText(this, R.string.download_failed, Toast.LENGTH_LONG).show();
        }
    }

    /** El de Capacitor salvo los errores HTTP, que se dejan a la web (ver arriba). */
    static class RitmyaWebViewClient extends BridgeWebViewClient {
        /** Última página de la web cargada (para «Sin conexión», ver arriba). */
        private String lastSiteUrl = null;

        RitmyaWebViewClient(Bridge bridge) {
            super(bridge);
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            super.onPageFinished(view, url);
            Uri uri = url == null ? null : Uri.parse(url);
            if (uri == null) return;
            if ("https".equals(uri.getScheme()) && SITE_HOST.equals(uri.getHost())) {
                lastSiteUrl = url;
            } else if (lastSiteUrl != null && url.endsWith("/index.html")) {
                view.evaluateJavascript("window.ritmyaResume&&window.ritmyaResume(" + JSONObject.quote(lastSiteUrl) + ")", null);
            }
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
