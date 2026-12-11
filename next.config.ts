import type { NextConfig } from "next";

// Host exacto del proyecto de Supabase (Storage, API y Realtime): ni comodines ni proyectos ajenos.
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const supabaseHost = (() => {
  try {
    return new URL(supabaseUrl).host;
  } catch {
    return "";
  }
})();
const supabaseParsed = (() => {
  try {
    return new URL(supabaseUrl);
  } catch {
    return null;
  }
})();
const supabaseProtocol = supabaseParsed?.protocol === "http:" ? ("http" as const) : ("https" as const);
const supabaseHostname = supabaseParsed?.hostname ?? "";
const supabasePort = supabaseParsed?.port ?? "";
const supabaseOrigin = supabaseHost ? `${supabaseUrl.startsWith("http://") ? "http" : "https"}://${supabaseHost}` : "";
const dev = process.env.NODE_ENV !== "production";

/**
 * Content-Security-Policy en modo Report-Only: no bloquea nada todavía. Las violaciones se envían a /api/csp-report
 * (report-uri y report-to) y quedan en la tabla csp_reports para ver qué habría que permitir (#336). Plan: revisar
 * los informes y, a partir del 1 de febrero de 2027, pasar a `Content-Security-Policy` obligatoria con nonces en el
 * proxy y sin 'unsafe-inline' en script-src. Las imágenes y vídeos de campañas pueden venir de URLs externas que
 * pega el admin, por eso img-src/media-src admiten https:.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  `media-src 'self' blob: https:${supabaseOrigin ? ` ${supabaseOrigin}` : ""}`,
  "font-src 'self' data:",
  `connect-src 'self'${supabaseOrigin ? ` ${supabaseOrigin} ${supabaseOrigin.replace(/^http/, "ws")}` : ""}${dev ? " ws: http://127.0.0.1:*" : ""}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  // Redsys: el pago se hace enviando un formulario a su TPV (src/lib/payments/redsys.ts).
  "form-action 'self' https://sis.redsys.es https://sis-t.redsys.es:25443",
  "object-src 'none'",
  "report-uri /api/csp-report",
  "report-to csp",
].join("; ");

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "Content-Security-Policy-Report-Only", value: csp },
  { key: "Reporting-Endpoints", value: 'csp="/api/csp-report"' },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: {
    // Caché del router en el navegador para páginas dinámicas: volver a una página del panel visitada hace menos de
    // 2 min es instantáneo (por defecto, 0: siempre se vuelve a pedir). Antes 30 s: en la app, cada vuelta a una
    // pestaña esperaba al servidor (audio de Joan, 10/12/2026: «va lento»). Cualquier acción que guarde algo la vacía
    // (revalidatePath / updateTag / cookies.set en una Server Action y router.refresh), así que lo propio se ve al
    // momento; lo que cambien otras personas puede tardar hasta 2 min en verse al volver a una página ya abierta, y la
    // app la vuelve a pedir al volver de segundo plano (AppShell).
    // static: lo que se precarga entero (prefetch en las pestañas de la app, AppShell), igual.
    staleTimes: { dynamic: 120, static: 120 },
  },
  async redirects() {
    const r = (source: string, destination: string) => ({ source, destination, permanent: false });
    return [
      // /app/creador no tiene pantalla: abre Campañas. Aquí, sin pasar por el layout del panel (revisión de la app, 11/12/2026).
      r("/app/creador", "/app/creador/campanas"),
      r("/app/creador/perfil", "/app/creador/cuenta"),
      r("/app/creador/ajustes", "/app/creador/cuenta"),
      r("/app/admin/web/mensajes", "/app/admin/mensajes"),
      r("/app/admin/artistas/nuevo", "/app/admin/artistas/nueva"),
      r("/app/admin/portada", "/app/admin/web/hero"),
      r("/app/admin/videos", "/app/admin/web/videos"),
      r("/app/admin/contenido", "/app/admin/web/testimonios"),
      r("/app/admin/diseno", "/app/admin/web/diseno"),
    ];
  },
  // Paneles, acceso y rutas internas fuera de los buscadores (respaldo del robots.txt y de la metadata).
  async headers() {
    const noindex = [{ key: "X-Robots-Tag", value: "noindex, nofollow" }];
    return [
      { source: "/(.*)", headers: securityHeaders },
      { source: "/app/:path*", headers: noindex },
      // Propuestas comerciales: enlace privado, nunca en buscadores.
      { source: "/propuesta/:path*", headers: noindex },
      { source: "/app", headers: noindex },
      { source: "/entrar", headers: noindex },
      { source: "/recuperar", headers: noindex },
      { source: "/auth/:path*", headers: noindex },
      { source: "/api/:path*", headers: noindex },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  images: {
    // Solo el Storage de nuestro proyecto (también el local de `supabase start`, por http y con puerto):
    // /_next/image no sirve de optimizador para terceros.
    remotePatterns: supabaseHost
      ? [{ protocol: supabaseProtocol, hostname: supabaseHostname, port: supabasePort, pathname: "/storage/v1/object/public/**" }]
      : [],
  },
};

export default nextConfig;
