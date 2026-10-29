import type { Metadata } from "next";
import { CtaBand, Hero, Section } from "@/components/site/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatNumber } from "@/lib/pricing";

export const metadata: Metadata = {
  title: "Casos y sobre nosotros",
  description: "Campañas hechas con Viralizamos y quién está detrás.",
};

interface CaseItem {
  artist: string;
  song?: string;
  creators?: number;
  videos?: number;
  views?: number;
  cpm_eur?: number;
  note?: string;
}

async function getCases(): Promise<CaseItem[]> {
  try {
    const admin = createAdminClient();
    const { data } = await admin.from("config").select("value").eq("key", "public.cases").maybeSingle();
    return Array.isArray(data?.value) ? (data!.value as unknown as CaseItem[]) : [];
  } catch {
    return [];
  }
}

export default async function CasosPage() {
  const cases = await getCases();
  return (
    <>
      <Hero eyebrow="Casos" title="Campañas que ya han sonado." intro="Cada ficha es una campaña real: artista, creadores, vídeos y views a 30 días." />
      <Section>
        {cases.length === 0 ? (
          <div className="card text-muted">
            Estamos cerrando las primeras campañas. Si quieres ser una de ellas,{" "}
            <a className="font-medium text-brand hover:underline" href="/registro?rol=artista">
              lanza la tuya
            </a>
            .
          </div>
        ) : (
          <ul className="grid gap-6 md:grid-cols-2">
            {cases.map((c, i) => (
              <li key={i} className="card">
                <p className="eyebrow">{c.song ?? "Campaña"}</p>
                <h2 className="mt-1 text-xl font-bold">{c.artist}</h2>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                  {c.creators != null && (<div><dt className="text-muted">Creadores</dt><dd className="font-semibold">{c.creators}</dd></div>)}
                  {c.videos != null && (<div><dt className="text-muted">Vídeos</dt><dd className="font-semibold">{c.videos}</dd></div>)}
                  {c.views != null && (<div><dt className="text-muted">Views</dt><dd className="font-semibold">{formatNumber(c.views)}</dd></div>)}
                  {c.cpm_eur != null && (<div><dt className="text-muted">CPM</dt><dd className="font-semibold">{c.cpm_eur} €</dd></div>)}
                </dl>
                {c.note && <p className="mt-3 text-sm text-muted">{c.note}</p>}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section eyebrow="Sobre nosotros" title="Quién está detrás">
        <div className="card max-w-2xl text-muted">
          <p>
            Viralizamos nace en Barcelona de la experiencia gestionando campañas de música con creadores y representando a creadores de contenido. Vimos lo mismo desde los dos lados: a los artistas les costaba encontrar creadores reales y a los creadores les costaba cobrar. Esto es la respuesta.
          </p>
        </div>
      </Section>

      <CtaBand title="Tu campaña puede ser la siguiente ficha" primary={{ href: "/registro?rol=artista", label: "Lanzar una campaña" }} />
    </>
  );
}
