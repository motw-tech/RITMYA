import type { Metadata } from "next";
import "./globals.css";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export const metadata: Metadata = {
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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
