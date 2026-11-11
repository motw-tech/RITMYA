import type { Metadata } from "next";
import Link from "next/link";
import { CtaBand, Hero, Section } from "@/components/site/ui";
import { BudgetCalculator } from "@/components/site/BudgetCalculator";
import { getCommissions, getPageMeta, getPricingParams } from "@/lib/config";
import { formatPct } from "@/lib/format";
import { prizeSplit } from "@/lib/prizes";
import { pageMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata("precios", {
    title: "Precios",
    description: "Gratis para creadores. Los artistas pagan el presupuesto de su campaña, todo incluido y sin cuotas. Condiciones a medida para sellos.",
    path: "/precios",
  });
}

export default async function PreciosPage() {
  const [commissions, pricing, meta] = await Promise.all([getCommissions(), getPricingParams(), getPageMeta("precios")]);
  const withdraw = formatPct(commissions.early_payout_pct);
  // El % de servicio no se publica (reunión del 07/11/2026): el artista ve su presupuesto, con el servicio dentro.
  return (
    <>
      <Hero
        eyebrow={meta.eyebrow || "Precios"}
        title={meta.title || "Sin cuotas. Pagas por campaña."}
        intro={meta.intro || "Registrarse es gratis. Los creadores cobran el precio que acuerdan por vídeo; los artistas pagan el presupuesto de su campaña, todo incluido, y solo se gasta en vídeos publicados."}
      />

      <Section>
        <div className="grid gap-6 md:grid-cols-3">
          <div className="card">
            <p className="eyebrow">Creadores</p>
            <p className="mt-2 text-3xl font-bold">Gratis para empezar</p>
            <p className="mt-2 text-sm text-muted">Cobras tu precio por cada vídeo publicado y verificado, menos la comisión de Ritmya ({formatPct(commissions.creator_fee_pct)}): si propones 100 €, recibes 90 €. A los {commissions.payout_wait_days} días lo cobras entero; si lo quieres antes, se descuenta un {withdraw} de gestión, y lo ves antes de pedir el cobro. Sin cuotas ni exclusividad.</p>
            <Link href="/registro" className="btn-secondary mt-6 w-full">
              Crear mi perfil
            </Link>
          </div>
          <div className="card border-2 border-brand">
            <p className="eyebrow">Artistas y managers</p>
            <p className="mt-2 text-3xl font-bold">Tu presupuesto, todo incluido</p>
            <p className="mt-2 text-sm text-muted">Decides cuánto invertir y lo ingresas por transferencia. Cada vídeo publicado y verificado se paga con él, al precio de cada creador. Lo que no se gaste se queda en tu saldo para la siguiente campaña.</p>
            <Link href="/registro?tipo=artista" className="btn-primary mt-6 w-full">
              Crear cuenta de artista
            </Link>
          </div>
          <div className="card">
            <p className="eyebrow">Sellos y marcas</p>
            <p className="mt-2 text-3xl font-bold">A medida</p>
            <p className="mt-2 text-sm text-muted">Condiciones para varios artistas o campañas recurrentes, con un equipo que gestiona todas desde la misma cuenta.</p>
            <Link href="/contacto" className="btn-secondary mt-6 w-full">
              Hablar con nosotros
            </Link>
          </div>
        </div>
      </Section>

      <Section eyebrow="Calculadora" title="¿Qué da de sí tu presupuesto?" intro="Mueve el presupuesto y el precio medio por vídeo: verás una estimación de vídeos y views.">
        <BudgetCalculator servicePct={commissions.artist_pct} cpmEur={pricing.cpm_eur} minPriceEur={pricing.min_eur} maxPriceEur={pricing.max_eur} prizes={{ poolPct: commissions.prize_pool_pct, split: prizeSplit(commissions) }} />
      </Section>

      <CtaBand title="Cómo funciona una campaña, paso a paso" text="Propuestas de los creadores, vídeos publicados y verificados, y cobro." primary={{ href: "/como-funciona", label: "Ver cómo funciona" }} />
    </>
  );
}
