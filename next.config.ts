import type { NextConfig } from "next";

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
    ],
  },
};

export default nextConfig;
