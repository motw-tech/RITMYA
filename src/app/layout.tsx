import type { Metadata } from "next";
import Script from "next/script";
import "./globals.css";
import { interTight, jakarta, jetbrainsMono, outfit } from "./fonts";
import NativeChrome from "@/components/app/NativeChrome";
import { getTheme, themeCss } from "@/lib/config";
import { siteUrl } from "@/lib/env";
import { defaultTitle, SITE_DESCRIPTION } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const theme = await getTheme();
  const name = theme.site_name;
  // El favicon editable solo como icono de pestaña; el de iOS es un PNG 180×180 generado (src/app/apple-touch-icon.png).
  const fav = theme.favicon_url;
  return {
    metadataBase: new URL(siteUrl()),
    title: { default: defaultTitle(name), template: `%s · ${name}` },
    description: SITE_DESCRIPTION,
    applicationName: name,
    openGraph: { type: "website", locale: "es_ES", siteName: name },
    twitter: { card: "summary_large_image" },
    // Sin favicon subido: el icono de la marca en SVG (nítido a cualquier tamaño); src/app/favicon.ico queda de respaldo.
    icons: { ...(fav ? { icon: fav, shortcut: fav } : { icon: [{ url: "/icon.svg", type: "image/svg+xml" }] }), apple: { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" } },
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = await getTheme();
  return (
    <html lang="es" className={`h-full antialiased ${outfit.variable} ${jakarta.variable} ${interTight.variable} ${jetbrainsMono.variable}`} suppressHydrationWarning>
      <head>
        {/* Marca <html class="js"> antes del primer pintado: las animaciones de aparición solo ocultan contenido si hay JS. */}
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
        {/* Tema editable (Admin → Diseño): solo afecta a la web pública y a las pantallas de acceso, no a los paneles. */}
        <style id="vz-theme" dangerouslySetInnerHTML={{ __html: themeCss(theme) }} />
      </head>
      <body className="min-h-full flex flex-col">
        {children}
        {/* Solo en la app (Capacitor): pantalla de arranque y barra de estado. En la web no hace nada. */}
        <NativeChrome />
        {/*
          Vercel Web Analytics (activado en el proyecto de Vercel): visitas agregadas y anónimas, sin cookies. Es el
          script oficial servido por Vercel en el mismo dominio (cumple la CSP); sigue solo los cambios de página.
          Solo en los despliegues de Vercel: en local esa ruta no existe.
        */}
        {process.env.VERCEL && (
          <>
            <Script id="va-init" strategy="afterInteractive">{"window.va=window.va||function(){(window.vaq=window.vaq||[]).push(arguments)};"}</Script>
            <Script src="/_vercel/insights/script.js" strategy="afterInteractive" />
          </>
        )}
      </body>
    </html>
  );
}
