import type { Metadata } from "next";
import Link from "next/link";
import { Arrow, CtaBand, Features, Hero, NumberedRows, Section } from "@/components/site/ui";
import { getCommissions, getCreatorMinimum, getPageMeta, getPricingParams } from "@/lib/config";
import { formatEur, formatInt, formatPct } from "@/lib/format";
import { platformsSentence } from "@/lib/site-platforms";
import { pageMetadata } from "@/lib/seo";
import { tierRangeCents } from "@/lib/cpm-tiers";

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata("creadores", {
    title: "Cuánto cobras por tus TikToks",
    description: "Ahora tú decides cuánto ganas por tus TikToks: propones tu precio dentro de tu rango, publicas a tu manera y cobras por cada vídeo aprobado, sin exclusividad.",
    path: "/creadores",
  });
}

const EXAMPLE_VIEWS = 18000;

export default async function CreadoresPage() {
  const [commissions, pricing, meta, minimum] = await Promise.all([getCommissions(), getPricingParams(), getPageMeta("creadores"), getCreatorMinimum()]);
  // Ejemplo con los tramos reales (cpm-tiers, los mismos del panel): rango de un baile con esa mediana de views.
  const range = tierRangeCents(EXAMPLE_VIEWS, "dance_trend");
  const eur = (cents: number) => formatEur(cents / 100, cents % 100 ? 2 : 0);
  const fee = Number(commissions.creator_fee_pct) || 0;
  const askCents = range ? Math.round((range.minCents + range.maxCents) / 200) * 100 : 0;
  return (
    <>
      <Hero
        eyebrow={meta.eyebrow || "Para influencers"}
        title={meta.title || "Ahora tú decides cuánto ganas por tus TikToks."}
        intro={meta.intro || "Haz trends de baile, lip sync o fotos con canciones nuevas. Tú pones el precio dentro de tu rango y cobras según tu alcance: cuanto más alcance y engagement, más cobras."}
      >
        <Link href="/registro" className="btn-primary btn-lg">
          Empezar a cobrar <Arrow dir="up-right" />
        </Link>
        <Link href="/como-funciona" className="btn-secondary btn-lg">
          Ver cómo funciona
        </Link>
      </Hero>

      <Section n={1} eyebrow="Qué ganas" title="Lo que cambia" accent="respecto al clipping." intro="Cobras por vídeo aprobado, no por views. Y compites contigo mismo, no con cuentas más grandes.">
        <Features
          items={[
            { title: "Tú pones el precio", text: `Nada de cobrar por views. Propones tu precio dentro de tu rango y, si el artista lo acepta, lo cobras por el vídeo que publicas siguiendo el brief. De lo que acuerdas se descuenta un ${formatPct(fee)} de gestión, y lo ves antes de proponer.` },
            { title: "Retira cuando quieras", text: `Cada vídeo suma a tu saldo cuando el artista lo aprueba. Te lo enviamos por transferencia: a Revolut, gratis; a otro banco, ${formatEur(commissions.bank_transfer_fee_eur, commissions.bank_transfer_fee_eur % 1 ? 2 : 0)} por cobro. Particular: sin factura. Autónomo o empresa: con tu factura. A los ${commissions.payout_wait_days} días lo retiras entero; antes (desde ${formatEur(commissions.early_payout_min_eur, 0)}), con un ${formatPct(commissions.early_payout_pct)}.` },
            { title: "Sin exclusividad", text: "Participas en las campañas que quieras y sigues trabajando con quien quieras." },
            { title: "Bolsa de premios", text: `Los 3 vídeos que más rinden frente a la mediana de views de su influencer se reparten el ${formatPct(commissions.prize_pool_pct)} de la campaña${Number(commissions.prize_pool_max_eur) > 0 ? ` (hasta ${Number(commissions.prize_pool_max_eur).toLocaleString("es-ES")} € por campaña)` : ""}. Si no ganas, cobras lo pactado igual.` },
            { title: "Sin esperas", text: "Cuando te aceptan, publicas en tu cuenta siguiendo el brief y pegas el enlace en tu panel. El artista tiene un plazo para aprobarlo; si no responde, queda aprobado." },
            { title: "Tu perfil es tu escaparate", text: "Los artistas ven tus métricas reales y un resumen de tu contenido antes de aceptar tu propuesta." },
          ]}
        />
      </Section>

      <Section n={2} eyebrow="Requisitos" title="Qué pedimos" accent="para entrar.">
        <NumberedRows
          items={[
            { title: "Cuenta activa", text: `En ${platformsSentence()}, con vídeos publicados recientemente.` },
            { title: "Contenido con cara", text: "Tú delante de la cámara, no edits anónimos ni cuentas de recopilación." },
            // Mínimo de Admin → Parámetros (el mismo que comprueba el alta). Por ahora solo cuenta TikTok.
            { title: "Audiencia real", text: `Buscamos al menos ${formatInt(minimum.min_followers)} seguidores y una media de ${formatInt(minimum.min_avg_views)} views por vídeo en TikTok (últimos 30 días). ¿Tienes menos? Solicita igualmente: revisamos cada perfil.` },
          ]}
        />
      </Section>

      <Section n={3} id="cuanto-cobras" eyebrow="Cuánto cobras" title="Cómo sale" accent="tu rango.">
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="r-card space-y-4 p-7 text-lg leading-relaxed text-muted lg:col-span-7 sm:p-9" data-reveal>
            <p>
              Leemos las views de tus vídeos con canción de los últimos 30 días (al menos {pricing.min_videos}) y con su <strong className="text-foreground">media</strong> te asignamos un rango de precio por vídeo en cada formato (baile, lip sync y fotos), según tu alcance y tu engagement.
            </p>
            <p>
              En cada campaña tú decides cuánto pides dentro de tu rango. Si tu alcance sube, tu rango sube: nadie cobra mucho menos de lo que debería, y no hay tope fijo para los perfiles con muchas visitas.
            </p>
            <p>
              Antes de enviar tu propuesta ves lo que vas a recibir.
            </p>
          </div>
          <div className="r-card relative flex flex-col overflow-hidden p-7 lg:col-span-5 sm:p-9" data-reveal data-reveal-delay="120">
            <div aria-hidden className="absolute inset-0 bg-[radial-gradient(ellipse_80%_70%_at_100%_0%,color-mix(in_srgb,var(--brand)_18%,transparent),transparent_70%)]" />
            <p className="r-mono relative text-[11px] text-brand-ink">Ejemplo</p>
            <dl className="relative mt-8 space-y-6">
              {[
                ["Mediana de views", formatInt(EXAMPLE_VIEWS)],
                ["Tu rango (baile)", range ? `${eur(range.minCents)}–${eur(range.maxCents)}` : "—"],
                [`Si pides ${eur(askCents)}, recibes`, eur(Math.round((askCents * (100 - fee)) / 100))],
              ].map(([k, v], i) => (
                <div key={k} className="flex items-baseline justify-between gap-4 border-b border-[var(--rule)] pb-4">
                  <dt className="r-mono text-[11px] text-muted">{k}</dt>
                  <dd className={`font-display text-4xl font-semibold tracking-tight ${i === 2 ? "text-brand-display" : ""}`}>{v}</dd>
                </div>
              ))}
            </dl>
            <p className="relative mt-6 text-sm text-muted">Y si tu vídeo es de los 3 que más rinden frente a tu mediana de views, además, premio de la bolsa.</p>
          </div>
        </div>
      </Section>

      <CtaBand title="Ahora tú decides" accent="cuánto ganas por tus TikToks." text="Regístrate gratis, conecta tu TikTok y propón tu precio en la primera campaña. Revisamos tu perfil antes de activarlo." primary={{ href: "/registro", label: "Empezar a cobrar" }} />
    </>
  );
}
