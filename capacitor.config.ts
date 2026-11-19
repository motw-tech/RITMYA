import type { CapacitorConfig } from "@capacitor/cli";

/**
 * App de iOS (Capacitor): un contenedor nativo que abre la web de producción. El panel necesita el servidor (sesión,
 * acciones de servidor), así que no se empaqueta como archivos estáticos: cada despliegue en Vercel actualiza la app
 * sin pasar por la App Store. `capacitor/www` solo se ve si no se puede cargar la web (sin conexión).
 *
 * allowNavigation: lo que se abre DENTRO de la app (la web, Supabase y el inicio de sesión con Apple). El resto de
 * enlaces (TikTok, Instagram, correo…) se abre fuera, en Safari o en su app.
 * appendUserAgent «RitmyaApp/<build>»: la web sabe que está en la app y en qué build (src/lib/app-client.ts). Desde la
 * build 3 enseña Apple, Google y Discord: Google y Discord se abren en ASWebAuthenticationSession (MainViewController)
 * y vuelven por ritmya://auth/callback (esquema registrado en Info.plist).
 * Desde la build 4, notificaciones push (APNs): la web pide permiso y guarda el token (src/lib/push/*). Con la app
 * abierta, la notificación también se enseña (presentationOptions).
 */
const config: CapacitorConfig = {
  appId: "com.majotek.ritmya",
  appName: "Ritmya",
  webDir: "capacitor/www",
  backgroundColor: "#0c0c0e",
  server: {
    url: "https://www.ritmya.com/app",
    allowNavigation: ["www.ritmya.com", "ritmya.com", "brkvaeetcnmwcrurllfa.supabase.co", "appleid.apple.com"],
    errorPath: "index.html",
  },
  ios: {
    appendUserAgent: "RitmyaApp/4",
    contentInset: "automatic",
    backgroundColor: "#0c0c0e",
    limitsNavigationsToAppBoundDomains: false,
  },
  plugins: {
    PushNotifications: {
      presentationOptions: ["badge", "sound", "banner", "list"],
    },
  },
};

export default config;
