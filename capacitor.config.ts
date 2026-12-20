import type { CapacitorConfig } from "@capacitor/cli";

/**
 * App de iOS y Android (Capacitor): un contenedor nativo que abre la web de producción. El panel necesita el servidor (sesión,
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
 * Desde la build 5 (fase 9, 06/12/2026): StatusBar, SplashScreen y Haptics (src/lib/native.ts, NativeChrome) y la app
 * de Android, con push por FCM (google-services.json, fuera de git: docs/app-movil.md → Android). La pantalla de
 * arranque se quita sola al pintar la web (NativeChrome); launchShowDuration es solo el tope si la web no llega a cargar.
 * Build 6 (18/12/2026, iOS 1.0.4 build 7 y Android 1.0.6 código 6): permisos de micrófono y de guardar en fotos en iOS
 * (grabar un vídeo al subir estadísticas cerraba la app) y el número de build alineado con el del binario (APP-01).
 * Build 7 (20/12/2026, iOS 1.0.5 build 8 y Android 1.0.7 código 7, bloque 3): descargas nativas (hoja de compartir en
 * iOS, gestor de descargas en Android), «Sin conexión» vuelve a la última página y Apple en Custom Tab en Android.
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
    appendUserAgent: "RitmyaApp/7",
    contentInset: "automatic",
    backgroundColor: "#0c0c0e",
    limitsNavigationsToAppBoundDomains: false,
    // Sin la vista previa de Safari al mantener pulsado un enlace (revisión de la app, 11/12/2026): en una app no se
    // espera. La web también la quita con -webkit-touch-callout (globals.css, .vz-app), pero no en las pantallas de acceso.
    allowsLinkPreview: false,
  },
  android: {
    // Mismo número de build que iOS: la web decide qué ofrecer por él (src/lib/app-client.ts). Sin google-services.json
    // la build no tiene push (RitmyaNativePlugin.pushAvailable): registrar cerraría la app.
    appendUserAgent: "RitmyaApp/7",
    backgroundColor: "#0c0c0e",
    // Solo https: nada de contenido mixto.
    allowMixedContent: false,
  },
  plugins: {
    PushNotifications: {
      presentationOptions: ["badge", "sound", "banner", "list"],
    },
    SplashScreen: {
      launchAutoHide: true,
      launchShowDuration: 4000,
      launchFadeOutDuration: 200,
      backgroundColor: "#0c0c0e",
      showSpinner: false,
      androidScaleType: "CENTER_CROP",
      splashFullScreen: false,
      splashImmersive: false,
    },
    // Android 15+ (borde a borde): iconos claros sobre el negro del arranque hasta que NativeChrome pinta cada pantalla
    // (RitmyaNativePlugin.setBars). Sin esto, SystemBars los ponía según el modo claro/oscuro del sistema.
    SystemBars: {
      style: "DARK",
    },
    StatusBar: {
      // Texto claro sobre el negro del arranque; NativeChrome lo cambia a oscuro en las pantallas de fondo Papel.
      style: "DARK",
      backgroundColor: "#0c0c0e",
    },
  },
};

export default config;
