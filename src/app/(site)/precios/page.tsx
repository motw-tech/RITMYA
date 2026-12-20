import type { Metadata } from "next";
import Link from "next/link";
import { Arrow, CtaBand, Hero, Section } from "@/components/site/ui";
import { BudgetCalculator } from "@/components/site/BudgetCalculator";
import { getCommissions, getPageMeta, getPricingParams } from "@/lib/config";
import { formatEur, formatPct } from "@/lib/format";
import { prizeSplit } from "@/lib/prizes";
import { pageMetadata } from "@/lib/seo";
// N7: el CPM que se comunica en la home (ARTIST_MAX_CPM_EUR, lo que paga el artista), no el cpm_eur antiguo del sugerido.
import { ARTIST_MAX_CPM_EUR } from "@/lib/site-content";

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata("precios", {
    title: "Precios",
    description: "Gratis para influencers. Los artistas pagan el presupuesto de su campaña, todo incluido y sin cuotas, y solo los vídeos que aprueban. Condiciones a medida para sellos.",
    path: "/precios",
  });
}

export default async function PreciosPage() {
  const [commissions, pricing, meta] = await Promise.all([getCommissions(), getPricingParams(), getPageMeta("precios")]);
  const withdraw = formatPct(commissions.early_payout_pct);
  // El % de servicio no se publica (reunión del 07/11/2026): el artista ve su presupuesto, con el servicio dentro.
  const plans = [
    {
      tag: "Influencers",
      title: "Gratis para empezar",
      price: "0 €",
      unit: "de alta",
      text: `Cobras por cada vídeo aprobado, con un ${formatPct(commissions.creator_fee_pct)} de gestión descontado. Antes de proponer tu precio ves lo que recibirás.`,
      points: [`Retiro gratis a los ${commissions.payout_wait_days} días`, `Antes (desde ${formatEur(commissions.early_payout_min_eur)}), con un ${withdraw}`, `A Revolut sin comisión; a otro banco, ${formatEur(commissions.bank_transfer_fee_eur, commissions.bank_transfer_fee_eur % 1 ? 2 : 0)} por cobro`, "Sin cuotas ni exclusividad"],
      href: "/registro",
      cta: "Empezar a cobrar",
      featured: false,
    },
    {
      tag: "Artistas y managers",
      title: "Tu presupuesto, todo incluido",
      price: "Tú decides",
      unit: "por campaña",
      text: "Decides cuánto invertir. Tu dinero no sale hasta que apruebas un vídeo, al precio que acordaste con cada influencer.",
      points: ["Lo que ves es lo que pagas", "Solo los vídeos que apruebas", "Lo que no se gaste queda en tu saldo"],
      href: "/registro?tipo=artista",
      cta: "Crear cuenta de artista",
      featured: true,
    },
    {
      tag: "Sellos y marcas",
      title: "A medida",
      price: "Hablemos",
      unit: "varios artistas",
      text: "Condiciones para varios artistas o campañas recurrentes, con un equipo que gestiona todas desde la misma cuenta.",
      points: ["Varias campañas a la vez", "Equipo con permisos", "Informe final de cada campaña"],
      href: "/contacto",
      cta: "Hablar con nosotros",
      featured: false,
    },
  ];
  return (
    <>
      <Hero
        eyebrow={meta.eyebrow || "Precios"}
        title={meta.title || "Sin cuotas. Pagas por campaña."}
        intro={meta.intro || "Registrarse es gratis. Los influencers cobran el precio que acuerdan por vídeo; los artistas pagan el presupuesto de su campaña, todo incluido, y solo se gasta en vídeos publicados."}
      />

      <Section n={1} eyebrow="Planes" title="Un modelo," accent="tres formas de usarlo.">
        <div className="grid gap-4 lg:grid-cols-3">
          {plans.map((p, i) => (
            <article key={p.tag} className={`r-card relative flex flex-col overflow-hidden p-7 sm:p-8 ${p.featured ? "border-[color-mix(in_srgb,var(--brand)_60%,transparent)]" : ""}`} data-reveal data-reveal-delay={String(i * 90)}>
              {p.featured && <div aria-hidden className="absolute inset-0 bg-[radial-gradient(ellipse_90%_60%_at_50%_0%,color-mix(in_srgb,var(--brand)_16%,transparent),transparent_70%)]" />}
              <div className="relative flex flex-1 flex-col">
                <div className="flex items-center justify-between gap-3">
                  <p className="r-mono text-[11px] text-brand-ink">{p.tag}</p>
                  {p.featured && <span className="r-mono rounded-[4px] bg-brand px-2 py-1 text-[10px] text-[#160804]">Lo más usado</span>}
                </div>
                <h3 className="mt-6 text-2xl">{p.title}</h3>
                <p className="font-display mt-6 text-5xl font-semibold tracking-tight">{p.price}</p>
                <p className="r-mono mt-2 text-[11px] text-muted">{p.unit}</p>
                <p className="mt-6 text-base leading-relaxed text-muted">{p.text}</p>
                <ul className="mt-6 space-y-3 border-t border-[var(--rule)] pt-6">
                  {p.points.map((x) => (
                    <li key={x} className="flex gap-3 text-[15px]">
                      <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-[1px] bg-brand" aria-hidden />
                      {x}
                    </li>
                  ))}
                </ul>
                <Link href={p.href} className={`${p.featured ? "btn-primary" : "btn-secondary"} mt-8 w-full`}>
                  {p.cta} <Arrow />
                </Link>
              </div>
            </article>
          ))}
        </div>
      </Section>

      <Section n={2} eyebrow="Calculadora" title="¿Qué da de sí" accent="tu presupuesto?" intro="Mueve el presupuesto y el precio medio por vídeo: verás una estimación de vídeos y views.">
        <BudgetCalculator servicePct={commissions.artist_pct} cpmEur={ARTIST_MAX_CPM_EUR * (1 - Math.min(Math.max(commissions.artist_pct, 0), 90) / 100)} minPriceEur={pricing.min_eur} maxPriceEur={pricing.max_eur} prizes={{ poolPct: commissions.prize_pool_pct, split: prizeSplit(commissions), maxEur: commissions.prize_pool_max_eur }} />
      </Section>

      <CtaBand title="Cómo funciona una campaña," accent="paso a paso." text="Propuestas de los influencers, vídeos publicados y aprobados, y cobro." primary={{ href: "/como-funciona", label: "Ver cómo funciona" }} />
    </>
  );
}
