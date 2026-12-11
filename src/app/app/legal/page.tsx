import type { Metadata } from "next";
import { legalContent, LegalSections } from "@/components/site/LegalSections";
import { BackButton } from "./BackButton";

export const metadata: Metadata = { title: "Legal" };

/**
 * Textos legales dentro de la app y de los paneles (revisión de la app, 11/12/2026): los enlaces de Cuenta y del acceso
 * llevaban a /legal de la web pública, con su menú, el aviso de cookies y sin forma de volver. Aquí solo el texto, con
 * «Volver» arriba. Se ve sin sesión (está en PUBLIC_APP del proxy) porque también se enlaza desde el acceso.
 */
export default async function AppLegalPage() {
  const content = await legalContent();
  return (
    <div className="min-h-dvh bg-[#fbf8f3] text-[#14213d]">
      <header className="sticky top-0 z-10 border-b border-[#e6e1d8] bg-[#fbf8f3]/95 px-4 py-1 backdrop-blur">
        <BackButton />
      </header>
      <main className="mx-auto max-w-2xl px-5 pb-16 pt-6">
        <h1 className="text-2xl font-extrabold">{content.meta.title || "Aviso legal, privacidad y términos"}</h1>
        <p className="mt-1 text-xs text-[#5b6475]">Última actualización · {content.updated}</p>
        <div className="mt-6 text-[15px] leading-relaxed text-[#5b6475] [overflow-wrap:anywhere] [&_h2]:mt-10 [&_h2]:scroll-mt-16 [&_h2]:text-xl [&_h2]:font-bold [&_h2]:text-[#14213d] [&_h3]:mt-6 [&_h3]:text-lg [&_h3]:font-semibold [&_h3]:text-[#14213d] [&_p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
          <LegalSections content={content} />
        </div>
      </main>
    </div>
  );
}
