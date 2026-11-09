import type { Metadata } from "next";
import Link from "next/link";
import { CtaBand, Hero, Section } from "@/components/site/ui";
import { BudgetCalculator } from "@/components/site/BudgetCalculator";
import { getCommissions, getPageMeta, getPricingParams } from "@/lib/config";
import { formatPct } from "@/lib/format";
import { prizeSplit } from "@/lib/prizes";
import { pageMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const c = await getCommissions();
  return pageMetadata("precios", {
    title: "Precios",
    description: `Gratis para creadores. Para artistas, un ${formatPct(c.artist_pct)} de servicio sobre lo que ingresan, sin cuotas. Condiciones a medida para sellos.`,
    path: "/precios",
  });
}

export default async function PreciosPage() {
  const [commissions, pricing, meta] = await Promise.all([getCommissions(), getPricingParams(), getPageMeta("precios")]);
  const withdraw = formatPct(commissions.early_payout_pct);
  const service = formatPct(commissions.artist_pct);
  return (
    <>
      <Hero
        eyebrow={meta.eyebrow || "Precios"}
        title={meta.title || "Sin cuotas. Pagas por campaña."}
        intro={meta.intro || `Registrarse es gratis para los creadores, que cobran el precio que acuerdan por vídeo. Los artistas pagan un ${service} de servicio sobre lo que ingresan; el resto es saldo para sus vídeos.`}
      />

      <Section>
        <div className="grid gap-6 md:grid-cols-3">
          <div className="card">
            <p className="eyebrow">Creadores</p>
            <p className="mt-2 text-3xl font-bold">Gratis para empezar</p>
            <p className="mt-2 text-sm text-muted">Cobras tu precio por cada vídeo aprobado. A los {commissions.payout_wait_days} días lo cobras entero; si lo quieres antes, se descuenta un {withdraw} de gestión, y lo ves antes de pedir el cobro. Sin cuotas ni exclusividad.</p>
            <Link href="/registro" className="btn-secondary mt-6 w-full">
              Crear mi perfil
            </Link>
          </div>
          <div className="card border-2 border-brand">
            <p className="eyebrow">Artistas y managers</p>
            <p className="mt-2 text-3xl font-bold">{service} de servicio</p>
            <p className="mt-2 text-sm text-muted">Sobre cada ingreso de saldo (porcentaje general; puede variar en acuerdos a medida). El resto queda en tu saldo y paga los vídeos que apruebes, al precio de cada creador. Lo que no uses sigue en tu saldo.</p>
            <Link href="/contacto" className="btn-primary mt-6 w-full">
              Lanzar una campaña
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

      <Section eyebrow="Calculadora" title="¿Qué da de sí tu presupuesto?" intro="Mueve el presupuesto y el precio medio por vídeo: verás cuánto queda como saldo para vídeos y una estimación de vídeos y views.">
        <BudgetCalculator servicePct={commissions.artist_pct} cpmEur={pricing.cpm_eur} minPriceEur={pricing.min_eur} maxPriceEur={pricing.max_eur} prizes={{ poolPct: commissions.prize_pool_pct, split: prizeSplit(commissions) }} />
      </Section>

      <CtaBand title="Cómo funciona una campaña, paso a paso" text="Propuestas de los creadores, revisión de cada vídeo antes de publicarse y cobro." primary={{ href: "/como-funciona", label: "Ver cómo funciona" }} />
    </>
  );
}
