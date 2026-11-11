import type { CapacitorConfig } from "@capacitor/cli";

/**
 * App de iOS (Capacitor): un contenedor nativo que abre la web de producción. El panel necesita el servidor (sesión,
 * acciones de servidor), así que no se empaqueta como archivos estáticos: cada despliegue en Vercel actualiza la app
 * sin pasar por la App Store. `capacitor/www` solo se ve si no se puede cargar la web (sin conexión).
 *
 * allowNavigation: lo que se abre DENTRO de la app (la web, Supabase y el inicio de sesión con Apple). El resto de
 * enlaces (TikTok, Instagram, correo…) se abre fuera, en Safari o en su app.
 * appendUserAgent «RitmyaApp»: la web sabe que está en la app (p. ej. solo enseña «Continuar con Apple»: Google y
 * los demás proveedores bloquean el inicio de sesión dentro de una app).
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
    appendUserAgent: "RitmyaApp/2",
    contentInset: "automatic",
    backgroundColor: "#0c0c0e",
    limitsNavigationsToAppBoundDomains: false,
  },
};

export default config;
