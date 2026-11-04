import type { NextConfig } from "next";

function supabaseImagePattern() {
  try {
    const u = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "");
    if (u.hostname.endsWith(".supabase.co")) return [];
    return [{ protocol: u.protocol.replace(":", "") as "http" | "https", hostname: u.hostname, port: u.port, pathname: "/storage/v1/object/public/**" }];
  } catch {
    return [];
  }
}

const nextConfig: NextConfig = {
  async redirects() {
    const r = (source: string, destination: string) => ({ source, destination, permanent: false });
    return [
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
      { source: "/app/:path*", headers: noindex },
      { source: "/app", headers: noindex },
      { source: "/entrar", headers: noindex },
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
    remotePatterns: [
      { protocol: "https", hostname: "**.tiktokcdn.com" },
      { protocol: "https", hostname: "**.tiktokcdn-us.com" },
      { protocol: "https", hostname: "**.cdninstagram.com" },
      { protocol: "https", hostname: "**.supabase.co" },
      // Supabase propio o local (desarrollo con `supabase start`): las imágenes del bucket media pasan por next/image.
      ...supabaseImagePattern(),
    ],
  },
};

export default nextConfig;
