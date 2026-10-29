import type { Metadata } from "next";
import Link from "next/link";
import { CtaBand, Hero, Section } from "@/components/site/ui";
import { BudgetCalculator } from "@/components/site/BudgetCalculator";
import { getCommissions, getPricingParams } from "@/lib/config";

export const metadata: Metadata = {
  title: "Precios",
  description: "Gratis para creadores. 20 % del presupuesto para artistas, sin cuotas. Tarifa a medida para sellos.",
};

export default async function PreciosPage() {
  const [commissions, pricing] = await Promise.all([getCommissions(), getPricingParams()]);
  return (
    <>
      <Hero eyebrow="Precios" title="Sin cuotas. Pagas por campaña." intro="Los creadores no pagan nada y cobran su precio íntegro. Los artistas pagan un porcentaje del presupuesto que fijan." />

      <Section>
        <div className="grid gap-6 md:grid-cols-3">
          <div className="card">
            <p className="eyebrow">Creadores</p>
            <p className="mt-2 text-3xl font-bold">Gratis</p>
            <p className="mt-2 text-sm text-muted">Fijas tu precio por vídeo y cobras ese precio. Sin cuotas, sin comisión, sin exclusividad.</p>
            <Link href="/registro?rol=creador" className="btn-secondary mt-6 w-full">
              Crear mi perfil
            </Link>
          </div>
          <div className="card border-2 border-brand">
            <p className="eyebrow">Artistas y managers</p>
            <p className="mt-2 text-3xl font-bold">{commissions.artist_pct} % del presupuesto</p>
            <p className="mt-2 text-sm text-muted">El resto va íntegro a los creadores: {commissions.fixed_pool_pct} % en precios fijos y {commissions.bonus_pool_pct} % en bonus por rendimiento. Lo no usado vuelve a tu saldo.</p>
            <Link href="/registro?rol=artista" className="btn-primary mt-6 w-full">
              Lanzar una campaña
            </Link>
          </div>
          <div className="card">
            <p className="eyebrow">Sellos y marcas</p>
            <p className="mt-2 text-3xl font-bold">A medida</p>
            <p className="mt-2 text-sm text-muted">Fee de gestión cerrado para varios artistas o campañas recurrentes, con informe agregado y factura única.</p>
            <Link href="/contacto" className="btn-secondary mt-6 w-full">
              Hablar con nosotros
            </Link>
          </div>
        </div>
      </Section>

      <Section eyebrow="Calculadora" title="¿Qué da de sí tu presupuesto?" intro="Mueve el presupuesto y mira cuánto va a creadores, cuánto a bonus y una estimación de vídeos y views.">
        <BudgetCalculator commissions={commissions} cpmEur={pricing.cpm_eur} />
      </Section>

      <CtaBand title="Las condiciones completas, en una página" text="Plazos, rondas de cambios, verificación y cancelaciones." primary={{ href: "/como-funciona", label: "Ver cómo funciona" }} />
    </>
  );
}
