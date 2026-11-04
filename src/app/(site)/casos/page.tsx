import type { Metadata } from "next";
import Link from "next/link";
import { CtaBand, Hero, Section } from "@/components/site/ui";
import { getCases, getPageMeta } from "@/lib/config";
import { formatDecimal, formatInt } from "@/lib/format";
import { pageMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const cases = await getCases();
  // Sin casos la página no se indexa (ni aparece en menú, footer ni sitemap) para no publicar contenido vacío.
  return pageMetadata("casos", { title: "Casos y sobre nosotros", description: "Campañas hechas con Viralizamos y quién está detrás.", path: "/casos", noindex: cases.length === 0 });
}

export default async function CasosPage() {
  const [cases, meta] = await Promise.all([getCases(), getPageMeta("casos")]);
  return (
    <>
      <Hero
        eyebrow={meta.eyebrow || (cases.length ? "Casos" : "Sobre nosotros")}
        title={meta.title || (cases.length ? "Campañas que ya han sonado." : "Quién está detrás de Viralizamos.")}
        intro={meta.intro || (cases.length ? "Cada ficha es una campaña real: artista, creadores, vídeos y views a 30 días." : "Unimos a artistas y sellos con creadores de contenido con cara, con precios claros y cada vídeo aprobado antes de publicarse.")}
      />
      <Section>
        {cases.length === 0 ? (
          <div className="card text-muted">
            Estamos cerrando las primeras campañas. Si quieres ser una de ellas,{" "}
            <Link className="font-medium text-brand-ink underline-offset-2 hover:underline" href="/contacto">
              lanza la tuya
            </Link>
            .
          </div>
        ) : (
          <ul className="grid gap-6 md:grid-cols-2">
            {cases.map((c, i) => (
              <li key={i} className="card">
                <p className="eyebrow">{c.song || "Campaña"}</p>
                <h2 className="mt-1 text-xl font-bold">{c.artist}</h2>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                  {c.creators != null && (<div><dt className="text-muted">Creadores</dt><dd className="font-semibold">{formatInt(c.creators)}</dd></div>)}
                  {c.videos != null && (<div><dt className="text-muted">Vídeos</dt><dd className="font-semibold">{formatInt(c.videos)}</dd></div>)}
                  {c.views != null && (<div><dt className="text-muted">Views</dt><dd className="font-semibold">{formatInt(c.views)}</dd></div>)}
                  {c.cpm_eur != null && (<div><dt className="text-muted">CPM</dt><dd className="font-semibold">{formatDecimal(c.cpm_eur, 2)} €</dd></div>)}
                </dl>
                {c.note && <p className="mt-3 text-sm text-muted">{c.note}</p>}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section eyebrow="Sobre nosotros" title="Quién está detrás">
        <div className="card max-w-2xl space-y-3 text-muted">
          <p>
            Viralizamos nace en Barcelona de la experiencia gestionando campañas de música con creadores y representando a creadores de contenido. Vimos lo mismo desde los dos lados: a los artistas les costaba encontrar creadores reales y a los creadores les costaba cobrar. Esto es la respuesta.
          </p>
          <p>
            Por eso aquí cada creador pone su precio antes de grabar, cada vídeo se aprueba antes de publicarse y el dinero de la campaña está en el saldo del artista desde el principio. <Link href="/como-funciona" className="font-medium text-brand-ink underline-offset-2 hover:underline">Así funciona</Link>.
          </p>
        </div>
      </Section>

      <CtaBand title="Tu campaña puede ser la siguiente ficha" primary={{ href: "/contacto", label: "Lanzar una campaña" }} />
    </>
  );
}
