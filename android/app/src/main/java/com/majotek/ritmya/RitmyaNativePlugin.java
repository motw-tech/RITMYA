package com.majotek.ritmya;

import android.content.Intent;
import android.net.Uri;
import androidx.browser.customtabs.CustomTabsIntent;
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
 */
@CapacitorPlugin(name = "RitmyaNative")
public class RitmyaNativePlugin extends Plugin {

    private static final String SITE_HOST = "www.ritmya.com";
    private static final String SUPABASE_HOST = "brkvaeetcnmwcrurllfa.supabase.co";
    private static final String CALLBACK_SCHEME = "ritmya";
    private static final Set<String> AUTH_SESSION_PROVIDERS = new HashSet<>(Arrays.asList("google", "discord"));

    /** Hay una Custom Tab de inicio de sesión abierta y aún no ha vuelto por ritmya://auth/callback. */
    private boolean authPending = false;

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

    /** https://<supabase>/auth/v1/authorize?provider=google|discord&redirect_to=https://www.ritmya.com/auth/app-callback… */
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
