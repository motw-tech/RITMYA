package com.majotek.ritmya;

import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.view.View;
import android.view.Window;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.core.graphics.ColorUtils;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * Lo propio de la app de Android (equivalente a MainViewController.swift en iOS).
 *
 * - Google y Discord: Google bloquea OAuth en vistas web embebidas (disallowed_useragent). La web pide esos dos con
 *   redirect_to = https://www.ritmya.com/auth/app-callback, que redirige a ritmya://auth/callback. Aquí se corta la
 *   navegación a /auth/v1/authorize de Supabase y se abre en una Custom Tab (Chrome, con sus sesiones). Al volver por
 *   ritmya://auth/callback (intent-filter de MainActivity), /auth/callback se carga en la vista web, que tiene el
 *   verificador PKCE en su cookie. Si se cierra la Custom Tab sin volver, la web recibe «ritmya:auth-cancel».
 * - pushAvailable(): sin google-services.json en la build no hay Firebase y registrar push cerraría la app; la web lo
 *   pregunta antes (PushRegistration).
 * - setBars({ top, bottom }): color de las franjas de la barra de estado y de la de gestos. En Android 15+ (target SDK 36)
 *   la app va de borde a borde: Capacitor 8 (SystemBars) deja la vista web entre las dos barras, pero lo que se ve
 *   detrás de ellas es el fondo de la ventana, del tema del sistema (blanco o casi negro), y StatusBar.setBackgroundColor
 *   ya no hace nada. Aquí se pinta ese fondo con el color de la cabecera (arriba) y de la barra de pestañas (abajo), y los
 *   iconos del sistema en claro u oscuro según cada color (src/lib/native.ts, NativeChrome).
 */
@CapacitorPlugin(name = "RitmyaNative")
public class RitmyaNativePlugin extends Plugin {

    private static final String SITE_HOST = "www.ritmya.com";
    private static final String SUPABASE_HOST = "brkvaeetcnmwcrurllfa.supabase.co";
    private static final String CALLBACK_SCHEME = "ritmya";
    /** Apple desde el protocolo 7: dentro del WebView no había «Cancelar» y Atrás volvía a mandar a Apple. */
    private static final Set<String> AUTH_SESSION_PROVIDERS = new HashSet<>(Arrays.asList("google", "discord", "apple"));

    /** Hay una Custom Tab de inicio de sesión abierta y aún no ha vuelto por ritmya://auth/callback. */
    private boolean authPending = false;

    /** Últimos colores pedidos por la web (null hasta la primera llamada): se vuelven a poner tras un cambio de tema. */
    private Integer barsTop = null;
    private Integer barsBottom = null;

    @PluginMethod
    public void setBars(PluginCall call) {
        int top;
        int bottom;
        try {
            top = Color.parseColor(call.getString("top", ""));
            bottom = Color.parseColor(call.getString("bottom", call.getString("top", "")));
        } catch (IllegalArgumentException e) {
            call.reject("Color no válido");
            return;
        }
        barsTop = top;
        barsBottom = bottom;
        getActivity().runOnUiThread(() -> {
            applyBars();
            call.resolve();
        });
    }

    @Override
    protected void handleOnConfigurationChanged(Configuration newConfig) {
        super.handleOnConfigurationChanged(newConfig);
        // SystemBars (Capacitor) vuelve a poner el fondo del tema al cambiar de modo claro/oscuro o al girar: después.
        View decor = getActivity().getWindow().getDecorView();
        decor.post(this::applyBars);
    }

    private void applyBars() {
        if (barsTop == null || barsBottom == null) return;
        Window window = getActivity().getWindow();
        View decor = window.getDecorView();
        decor.setBackground(new SplitColorDrawable(barsTop, barsBottom));
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decor);
        controller.setAppearanceLightStatusBars(ColorUtils.calculateLuminance(barsTop) > 0.5);
        controller.setAppearanceLightNavigationBars(ColorUtils.calculateLuminance(barsBottom) > 0.5);
    }

    /** Fondo de la ventana: la mitad de arriba de un color (barra de estado) y la de abajo de otro (barra de gestos). */
    static final class SplitColorDrawable extends Drawable {

        private final Paint top = new Paint();
        private final Paint bottom = new Paint();

        SplitColorDrawable(int topColor, int bottomColor) {
            top.setColor(topColor);
            bottom.setColor(bottomColor);
        }

        @Override
        public void draw(Canvas canvas) {
            Rect r = getBounds();
            int mid = r.top + r.height() / 2;
            canvas.drawRect(r.left, r.top, r.right, mid, top);
            canvas.drawRect(r.left, mid, r.right, r.bottom, bottom);
        }

        @Override
        public void setAlpha(int alpha) {}

        @Override
        public void setColorFilter(ColorFilter colorFilter) {}

        @Override
        public int getOpacity() {
            return PixelFormat.OPAQUE;
        }
    }

    @PluginMethod
    public void pushAvailable(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("available", getContext().getResources().getBoolean(R.bool.ritmya_push_enabled));
        call.resolve(ret);
    }

    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        if (!isAuthSessionUrl(url)) return null;
        try {
            CustomTabsIntent tab = new CustomTabsIntent.Builder().setShowTitle(true).build();
            authPending = true;
            tab.launchUrl(getActivity(), url);
            return true;
        } catch (Exception e) {
            authPending = false;
            Logger.error("RitmyaNative", "No se pudo abrir la Custom Tab", e);
            return null; // que siga el flujo normal de Capacitor
        }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        Uri data = intent == null ? null : intent.getData();
        String target = webCallbackUrl(data);
        if (target == null) return;
        authPending = false;
        getBridge().getWebView().post(() -> getBridge().getWebView().loadUrl(target));
    }

    @Override
    protected void handleOnResume() {
        // Se ha vuelto a la app sin pasar por ritmya://auth/callback: la Custom Tab se cerró (cancelado).
        if (!authPending) return;
        authPending = false;
        getBridge().triggerWindowJSEvent("ritmya:auth-cancel");
    }

    /** https://<supabase>/auth/v1/authorize?provider=google|discord|apple&redirect_to=https://www.ritmya.com/auth/app-callback… */
    static boolean isAuthSessionUrl(Uri url) {
        if (url == null || !"https".equals(url.getScheme()) || !SUPABASE_HOST.equals(url.getHost())) return false;
        if (!"/auth/v1/authorize".equals(url.getPath())) return false;
        String provider = url.getQueryParameter("provider");
        if (provider == null || !AUTH_SESSION_PROVIDERS.contains(provider)) return false;
        String redirect = url.getQueryParameter("redirect_to");
        if (redirect == null) return false;
        Uri r = Uri.parse(redirect);
        return SITE_HOST.equals(r.getHost()) && "/auth/app-callback".equals(r.getPath());
    }

    /** ritmya://auth/callback?<query> → https://www.ritmya.com/auth/callback?<query> (la ruta valida los parámetros). */
    static String webCallbackUrl(Uri url) {
        if (url == null || !CALLBACK_SCHEME.equals(url.getScheme()) || !"auth".equals(url.getHost())) return null;
        if (!"/callback".equals(url.getPath())) return null;
        String query = url.getEncodedQuery();
        return "https://" + SITE_HOST + "/auth/callback" + (query == null ? "" : "?" + query);
    }
}
