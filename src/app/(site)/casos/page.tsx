import type { Metadata } from "next";
import Link from "next/link";
import { CtaBand, Hero, Section } from "@/components/site/ui";
import { getCases, getPageMeta } from "@/lib/config";
import { formatDecimal, formatInt } from "@/lib/format";
import { pageMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const cases = await getCases();
  // Sin casos la página no se indexa (ni aparece en menú, footer ni sitemap) para no publicar contenido vacío.
  return pageMetadata("casos", { title: "Casos y sobre nosotros", description: "Campañas hechas con Ritmya y quién está detrás.", path: "/casos", noindex: cases.length === 0 });
}

export default async function CasosPage() {
  const [cases, meta] = await Promise.all([getCases(), getPageMeta("casos")]);
  return (
    <>
      <Hero
        eyebrow={meta.eyebrow || (cases.length ? "Casos" : "Sobre nosotros")}
        title={meta.title || (cases.length ? "Campañas que ya han sonado." : "Quién está detrás de Ritmya.")}
        intro={meta.intro || (cases.length ? "Cada ficha es una campaña real: artista, creadores, vídeos y views a 30 días." : "Unimos a artistas y sellos con creadores de contenido con cara, con precios claros y cada vídeo verificado en la cuenta del creador.")}
      />
      <Section n={1} eyebrow={cases.length ? "Campañas" : "Primeras campañas"} title={cases.length ? "Lo que ya" : "Estamos cerrando"} accent={cases.length ? "ha sonado." : "las primeras."}>
        {cases.length === 0 ? (
          <div className="r-card p-8 text-lg text-muted" data-reveal>
            Si quieres que tu campaña sea una de ellas,{" "}
            <Link className="text-foreground underline decoration-brand underline-offset-4" href="/contacto">
              lanza la tuya
            </Link>
            .
          </div>
        ) : (
          <ul className="grid gap-4 md:grid-cols-2">
            {cases.map((c, i) => (
              <li key={i} className="r-card r-card-hover p-7 sm:p-8" data-reveal data-reveal-delay={String(Math.min(i, 6) * 70)}>
                <p className="r-mono text-[11px] text-brand-ink">{c.song || "Campaña"}</p>
                <h2 className="mt-4 text-3xl">{c.artist}</h2>
                <dl className="mt-8 grid grid-cols-2 gap-x-4 gap-y-6 border-t border-[var(--rule)] pt-6 sm:grid-cols-4">
                  {c.creators != null && (<div className="min-w-0"><dt className="r-mono text-[10px] text-muted">Creadores</dt><dd className="font-display mt-1 break-words text-xl font-semibold sm:text-2xl">{formatInt(c.creators)}</dd></div>)}
                  {c.videos != null && (<div className="min-w-0"><dt className="r-mono text-[10px] text-muted">Vídeos</dt><dd className="font-display mt-1 break-words text-xl font-semibold sm:text-2xl">{formatInt(c.videos)}</dd></div>)}
                  {c.views != null && (<div className="min-w-0"><dt className="r-mono text-[10px] text-muted">Views</dt><dd className="font-display mt-1 break-words text-xl font-semibold sm:text-2xl">{formatInt(c.views)}</dd></div>)}
                  {c.cpm_eur != null && (<div className="min-w-0"><dt className="r-mono text-[10px] text-muted">CPM</dt><dd className="font-display mt-1 break-words text-xl font-semibold sm:text-2xl">{formatDecimal(c.cpm_eur, 2)} €</dd></div>)}
                </dl>
                {c.note && <p className="mt-6 text-base text-muted">{c.note}</p>}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section n={2} eyebrow="Sobre nosotros" title="Quién está" accent="detrás.">
        <div className="grid gap-6 text-lg leading-relaxed text-muted lg:grid-cols-2" data-reveal>
          <p>
            Ritmya nace en Barcelona de la experiencia gestionando campañas de música con creadores y representando a creadores de contenido. Vimos lo mismo desde los dos lados: a los artistas les costaba encontrar creadores reales y a los creadores les costaba cobrar.
          </p>
          <p>
            Por eso aquí cada creador sabe su precio antes de grabar, cada vídeo se verifica en su cuenta y el dinero de la campaña está en el saldo del artista desde el principio. <Link href="/como-funciona" className="text-foreground underline decoration-brand underline-offset-4">Así funciona</Link>.
          </p>
        </div>
      </Section>

      <CtaBand title="Tu campaña puede ser" accent="la siguiente." primary={{ href: "/contacto", label: "Lanzar una campaña" }} />
    </>
  );
}
