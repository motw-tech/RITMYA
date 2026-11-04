import type { Metadata } from "next";
import "./globals.css";
import { getTheme, themeCss } from "@/lib/config";

import { siteUrl as getSiteUrl } from "@/lib/env";

const siteUrl = getSiteUrl();

export async function generateMetadata(): Promise<Metadata> {
  const theme = await getTheme();
  return {
    ...baseMetadata,
    icons: theme.favicon_url ? { icon: theme.favicon_url, shortcut: theme.favicon_url, apple: theme.favicon_url } : undefined,
  };
}

const baseMetadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Viralizamos — Tu sound en decenas de cuentas reales",
    template: "%s · Viralizamos",
  },
  description:
    "Marketplace que conecta artistas y sellos con creadores de contenido con cara. Campañas con presupuesto cerrado; los creadores cobran por vídeo aprobado.",
  openGraph: {
    type: "website",
    locale: "es_ES",
    siteName: "Viralizamos",
  },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = await getTheme();
  return (
    <html lang="es" className="h-full antialiased">
      <head>
        <style id="vz-theme" dangerouslySetInnerHTML={{ __html: themeCss(theme) }} />
      </head>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
