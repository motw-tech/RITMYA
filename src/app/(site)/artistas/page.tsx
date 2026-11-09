import type { Metadata } from "next";
import Link from "next/link";
import { CtaBand, Features, Hero, Section } from "@/components/site/ui";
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
  const e = estimateCampaign(EXAMPLE_BUDGET, commissions.artist_pct, EXAMPLE_PRICE, pricing.cpm_eur, { poolPct: commissions.prize_pool_pct, split: prizeSplit(commissions) });
  return (
    <>
      <Hero
        eyebrow={meta.eyebrow || "Para artistas y sellos"}
        title={meta.title || "Tu canción en decenas de cuentas reales."}
        intro={meta.intro || "Creas tu campaña con tu sound y tu presupuesto. Los creadores te envían propuestas con su precio y tú eliges quién entra, o lo elegimos por ti. Solo pagas los vídeos publicados que cumplen tu brief."}
      >
        <Link href="/registro?tipo=artista" className="btn-primary">
          Crear cuenta de artista
        </Link>
        <Link href="/precios" className="btn-secondary">
          Ver precios
        </Link>
      </Hero>

      <Section eyebrow="Qué recibes" title="Control sobre cada vídeo, sin gestionar a nadie">
        <Features
          items={[
            { title: "Creadores con cara", text: "Audiencia propia, no cuentas de edits. Ves sus métricas reales antes de aceptar su propuesta." },
            { title: "Solo pagas lo publicado", text: "Cada creador publica su vídeo siguiendo tu brief y pega el enlace. Comprobamos que lleva tu canción y está dentro de fechas; si no cumple, no se paga." },
            { title: "Presupuesto cerrado", text: "Pones el presupuesto de la campaña, todo incluido. Cada vídeo verificado se paga con él al precio acordado y lo que no se gaste queda en tu saldo para la siguiente." },
            { title: "Precio por creador, claro", text: "Cada creador propone su precio por vídeo y tú aceptas, haces una contraoferta o rechazas. Si la campaña va por CPM, cada creador cobra según su media de views, sin negociar." },
            { title: "Todo en tu panel", text: "Propuestas, creadores dentro, vídeos publicados, resultados y avance de cada campaña, en una pantalla y con tu equipo." },
            { title: "Bolsa de premios", text: `El ${formatPct(commissions.prize_pool_pct)} de la bolsa de cada campaña premia a los 3 creadores cuyo mejor vídeo rinde más frente a su propia media de views al terminar la campaña (${formatPct(commissions.prize_first_pct)}, ${formatPct(commissions.prize_second_pct)} y ${formatPct(commissions.prize_third_pct)} de la bolsa). Todos compiten por destacar; lo que no se adjudique vuelve a tu saldo.` },
          ]}
        />
      </Section>

      <Section eyebrow="Cómo se forma el precio" title={`Ejemplo con ${formatEur(EXAMPLE_BUDGET)}`}>
        <div className="grid gap-6 md:grid-cols-2">
          <div className="card">
            <table className="w-full text-sm">
              <caption className="sr-only">Ejemplo de campaña de {formatEur(EXAMPLE_BUDGET)}</caption>
              <tbody className="divide-y divide-border">
                <tr><th scope="row" className="py-2 text-left font-normal">Presupuesto, todo incluido</th><td className="py-2 text-right font-semibold">{formatEur(e.budgetEur)}</td></tr>
                {e.prizeReservedEur > 0 && <tr><th scope="row" className="py-2 text-left font-normal text-muted">Premios para los 3 mejores vídeos</th><td className="py-2 text-right">{formatEur(e.prizeReservedEur)}</td></tr>}
                <tr>
                  <th scope="row" className="py-2 text-left font-normal">Estimación a {formatEur(EXAMPLE_PRICE)} por vídeo</th>
                  <td className="py-2 text-right font-semibold">
                    ~{formatInt(e.videos)} vídeos · ~{formatInt(e.views)} views · CPM ≈ {formatDecimal(e.cpmEur, 1)} €
                  </td>
                </tr>
              </tbody>
            </table>
            <p className="help mt-3">Misma cuenta que la calculadora de precios. Las views dependen de los creadores que aceptes. Los premios se reparten al cerrar la campaña; lo que no se adjudique vuelve a tu saldo.</p>
          </div>
          <div className="card">
            <h3 className="font-semibold">Frente al clipping</h3>
            <p className="mt-2 text-sm text-muted">Cientos de clips anónimos a CPM. Barato por view, pero sin cara, sin control del contenido y sin audiencia que siga al creador.</p>
            <h3 className="mt-5 font-semibold">Frente a una agencia</h3>
            <p className="mt-2 text-sm text-muted">Mismo tipo de creadores, pero con el precio por creador a la vista, sin mínimos de agencia y con todo el proceso en una pantalla.</p>
          </div>
        </div>
      </Section>

      <CtaBand title="Lanza tu primera campaña" text="Crea tu cuenta de artista y envía tu campaña: la revisamos y la publicamos para los creadores." primary={{ href: "/registro?tipo=artista", label: "Crear cuenta de artista" }} secondary={{ href: "/contacto", label: "Soy un sello, quiero hablar" }} />
    </>
  );
}
