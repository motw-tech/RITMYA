import type { Metadata } from "next";
import Link from "next/link";
import { Arrow, CtaBand, Features, Hero, Section } from "@/components/site/ui";
import { getCommissions, getPageMeta, getPricingParams } from "@/lib/config";
import { formatDecimal, formatEur, formatInt, formatPct } from "@/lib/format";
import { estimateCampaign } from "@/lib/site-economics";
import { prizeSplit } from "@/lib/prizes";
import { pageMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata("artistas", {
    title: "Para artistas y sellos",
    description: "Tu canción en decenas de cuentas reales. Presupuesto cerrado, propuestas con precio por creador y solo pagas los vídeos publicados que cumplen tu brief.",
    path: "/artistas",
  });
}

/** Supuestos del ejemplo: los mismos que la calculadora de /precios al abrirla. */
const EXAMPLE_BUDGET = 1500;
const EXAMPLE_PRICE = 80;

export default async function ArtistasPage() {
  const [commissions, pricing, meta] = await Promise.all([getCommissions(), getPricingParams(), getPageMeta("artistas")]);
  const e = estimateCampaign(EXAMPLE_BUDGET, commissions.artist_pct, EXAMPLE_PRICE, pricing.cpm_eur, { poolPct: commissions.prize_pool_pct, split: prizeSplit(commissions), maxEur: commissions.prize_pool_max_eur });
  return (
    <>
      <Hero
        eyebrow={meta.eyebrow || "Para artistas y sellos"}
        title={meta.title || "Tu canción en decenas de cuentas reales."}
        intro={meta.intro || "Creas tu campaña con tu sound y tu presupuesto. Los creadores te envían propuestas con su precio y tú eliges quién entra, o lo elegimos por ti. Solo pagas los vídeos publicados que cumplen tu brief."}
      >
        <Link href="/registro?tipo=artista" className="btn-primary btn-lg">
          Crear cuenta de artista <Arrow dir="up-right" />
        </Link>
        <Link href="/precios" className="btn-secondary btn-lg">
          Ver precios
        </Link>
      </Hero>

      <Section n={1} eyebrow="Qué recibes" title="Control sobre cada vídeo," accent="sin gestionar a nadie." intro="Tú pones la canción, el brief y el presupuesto. Nosotros revisamos a los creadores y verificamos cada vídeo.">
        <Features
          items={[
            { title: "Creadores con cara", text: "Audiencia propia, no cuentas de edits. Ves sus métricas reales y un resumen de su contenido antes de aceptar su propuesta." },
            { title: "Solo pagas lo publicado", text: "Cada creador publica su vídeo siguiendo tu brief y pega el enlace. Comprobamos que lleva tu canción y está dentro de fechas; si no cumple, no se paga." },
            { title: "Presupuesto cerrado", text: "Pones el presupuesto de la campaña, todo incluido, y trabajas con esa cifra. Lo que no se gaste queda en tu saldo para la siguiente." },
            { title: "Precio por creador, claro", text: "Cada creador propone su precio por vídeo y tú aceptas, haces una contraoferta o rechazas. Si fijas un máximo por vídeo, nadie lo supera." },
            { title: "Todo en tu panel", text: "Propuestas, creadores dentro, vídeos publicados, resultados y avance de cada campaña, en una pantalla y con tu equipo." },
            { title: "Bolsa de premios", text: `El ${formatPct(commissions.prize_pool_pct)} de cada campaña${Number(commissions.prize_pool_max_eur) > 0 ? ` (hasta ${Number(commissions.prize_pool_max_eur).toLocaleString("es-ES")} € por campaña)` : ""} premia a los 3 creadores cuyo mejor vídeo rinde más frente a su propia media (${formatPct(commissions.prize_first_pct)}, ${formatPct(commissions.prize_second_pct)} y ${formatPct(commissions.prize_third_pct)}). Lo que no se adjudique vuelve a tu saldo.` },
          ]}
        />
      </Section>

      <Section n={2} eyebrow="Cómo se forma el precio" title={`Ejemplo con`} accent={`${formatEur(EXAMPLE_BUDGET)}.`} intro="Misma cuenta que la calculadora de precios. Las views dependen de los creadores que aceptes.">
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="r-card p-7 lg:col-span-7 sm:p-9" data-reveal>
            <table className="w-full">
              <caption className="sr-only">Ejemplo de campaña de {formatEur(EXAMPLE_BUDGET)}</caption>
              <tbody>
                {[
                  ["Presupuesto, todo incluido", formatEur(e.budgetEur), true],
                  ...(e.prizeReservedEur > 0 ? [["Premios para los 3 mejores vídeos", formatEur(e.prizeReservedEur), false] as const] : []),
                  [`Vídeos a ${formatEur(EXAMPLE_PRICE)}`, `~${formatInt(e.videos)}`, true],
                  ["Views estimadas", `~${formatInt(e.views)}`, false],
                  ["CPM previsto", `≈ ${formatDecimal(e.cpmEur, 1)} €`, false],
                ].map(([k, v, strong]) => (
                  <tr key={String(k)} className="border-b border-[var(--rule)] last:border-0">
                    <th scope="row" className="r-mono py-4 text-left text-[11px] font-normal text-muted">{k}</th>
                    <td className={`font-display py-4 text-right tracking-tight ${strong ? "text-3xl font-semibold" : "text-xl"}`}>{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid gap-4 lg:col-span-5">
            {[
              ["Frente al clipping", "Cientos de clips anónimos a CPM. Barato por view, pero sin cara, sin control del contenido y sin audiencia que siga al creador."],
              ["Frente a una agencia", "Mismo tipo de creadores, pero con el precio de cada uno a la vista, sin mínimos de agencia y con todo el proceso en una pantalla."],
            ].map(([t, x], i) => (
              <div key={t} className="r-card p-7" data-reveal data-reveal-delay={String(100 + i * 80)}>
                <p className="r-mono text-[11px] text-brand-ink">{t}</p>
                <p className="mt-4 text-base leading-relaxed text-muted">{x}</p>
              </div>
            ))}
          </div>
        </div>
      </Section>

      <CtaBand title="Lanza tu" accent="primera campaña." text="Crea tu cuenta de artista y envía tu campaña: la revisamos y la publicamos para los creadores." primary={{ href: "/registro?tipo=artista", label: "Crear cuenta de artista" }} secondary={{ href: "/contacto", label: "Soy un sello, quiero hablar" }} />
    </>
  );
}
