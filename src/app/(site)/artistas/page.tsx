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
    description: "Tu canción en decenas de cuentas reales. Presupuesto cerrado, propuestas con precio por creador y aprobación de cada vídeo antes de publicarse.",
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
        intro={meta.intro || "Creas tu campaña con tu sound y tu presupuesto. Los creadores te envían propuestas con su precio, tú eliges y apruebas cada vídeo antes de que se publique."}
      >
        <Link href="/contacto" className="btn-primary">
          Solicitar acceso
        </Link>
        <Link href="/precios" className="btn-secondary">
          Ver precios
        </Link>
      </Hero>

      <Section eyebrow="Qué recibes" title="Control sobre cada vídeo, sin gestionar a nadie">
        <Features
          items={[
            { title: "Creadores con cara", text: "Audiencia propia, no cuentas de edits. Ves sus métricas reales antes de aceptar su propuesta." },
            { title: "Apruebas antes de publicar", text: "Cada creador sube su vídeo para revisión. Lo apruebas o pides cambios. Nada sale sin tu OK." },
            { title: "Presupuesto cerrado", text: "Ingresas saldo y cada vídeo aprobado se paga con él al precio acordado. Lo que no uses sigue en tu saldo." },
            { title: "Precio por creador, claro", text: "Cada creador propone su precio por vídeo y tú aceptas, haces una contraoferta o rechazas. O fija un CPM en la campaña y cada creador cobra según su media de views, sin negociar." },
            { title: "Todo en tu panel", text: "Propuestas, creadores dentro, vídeos en revisión y dinero de cada campaña, en una pantalla y con tu equipo." },
            { title: "Bolsa de premios", text: `El ${formatPct(commissions.prize_pool_pct)} de la bolsa de cada campaña premia a los 3 creadores cuyo mejor vídeo rinde más frente a su propia media de views a los 7 días (${formatPct(commissions.prize_first_pct)}, ${formatPct(commissions.prize_second_pct)} y ${formatPct(commissions.prize_third_pct)} de la bolsa). Todos compiten por destacar; lo que no se adjudique vuelve a tu saldo.` },
          ]}
        />
      </Section>

      <Section eyebrow="Cómo se forma el precio" title={`Ejemplo con ${formatEur(EXAMPLE_BUDGET)}`}>
        <div className="grid gap-6 md:grid-cols-2">
          <div className="card">
            <table className="w-full text-sm">
              <caption className="sr-only">Ejemplo de reparto de un ingreso de {formatEur(EXAMPLE_BUDGET)}</caption>
              <tbody className="divide-y divide-border">
                <tr><th scope="row" className="py-2 text-left font-normal">Ingreso</th><td className="py-2 text-right font-semibold">{formatEur(e.budgetEur)}</td></tr>
                <tr><th scope="row" className="py-2 text-left font-normal text-muted">Servicio Viralizamos ({formatPct(commissions.artist_pct)})</th><td className="py-2 text-right">{formatEur(e.feeEur)}</td></tr>
                <tr><th scope="row" className="py-2 text-left font-normal text-muted">Saldo para vídeos</th><td className="py-2 text-right">{formatEur(e.balanceEur)}</td></tr>
                {e.prizeReservedEur > 0 && <tr><th scope="row" className="py-2 text-left font-normal text-muted">Bolsa de premios para el top 3 ({formatPct(commissions.prize_pool_pct)})</th><td className="py-2 text-right">{formatEur(e.prizeReservedEur)}</td></tr>}
                <tr>
                  <th scope="row" className="py-2 text-left font-normal">Estimación a {formatEur(EXAMPLE_PRICE)} por vídeo</th>
                  <td className="py-2 text-right font-semibold">
                    ~{formatInt(e.videos)} vídeos · ~{formatInt(e.views)} views · CPM ≈ {formatDecimal(e.cpmEur, 1)} €
                  </td>
                </tr>
              </tbody>
            </table>
            <p className="help mt-3">Misma cuenta que la calculadora de precios. Las views dependen de los creadores que aceptes; el % de servicio es el general. Los premios se reparten al cerrar la campaña; lo que no se adjudique vuelve a tu saldo.</p>
          </div>
          <div className="card">
            <h3 className="font-semibold">Frente al clipping</h3>
            <p className="mt-2 text-sm text-muted">Cientos de clips anónimos a CPM. Barato por view, pero sin cara, sin control del contenido y sin audiencia que siga al creador.</p>
            <h3 className="mt-5 font-semibold">Frente a una agencia</h3>
            <p className="mt-2 text-sm text-muted">Mismo tipo de creadores, pero con el precio por creador a la vista, sin mínimos de agencia y con todo el proceso en una pantalla.</p>
          </div>
        </div>
      </Section>

      <CtaBand title="Lanza tu primera campaña" text="Cuéntanos tu lanzamiento y te damos acceso para crear tu campaña." primary={{ href: "/contacto", label: "Solicitar acceso" }} secondary={{ href: "/contacto", label: "Soy un sello, quiero hablar" }} />
    </>
  );
}
