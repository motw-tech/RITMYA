import type { Metadata } from "next";
import Link from "next/link";
import { Arrow, CtaBand, Features, Hero, NumberedRows, Section } from "@/components/site/ui";
import { getCommissions, getCreatorMinimum, getPageMeta, getPricingParams } from "@/lib/config";
import { formatEur, formatInt, formatPct } from "@/lib/format";
import { platformsSentence } from "@/lib/site-platforms";
import { pageMetadata } from "@/lib/seo";
import { suggestedPriceEur } from "@/lib/site-economics";

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata("creadores", {
    title: "Para creadores",
    description: "Cobra por vídeo con artistas y sellos. Tú propones tu precio, publicas a tu manera y cobras por cada vídeo verificado, sin exclusividad.",
    path: "/creadores",
  });
}

const EXAMPLE_VIEWS = 18000;

export default async function CreadoresPage() {
  const [commissions, pricing, meta, minimum] = await Promise.all([getCommissions(), getPricingParams(), getPageMeta("creadores"), getCreatorMinimum()]);
  const example = suggestedPriceEur(EXAMPLE_VIEWS, pricing);
  const cpm = formatEur(pricing.cpm_eur, pricing.cpm_eur % 1 ? 2 : 0);
  const fee = Number(commissions.creator_fee_pct) || 0;
  return (
    <>
      <Hero
        eyebrow={meta.eyebrow || "Para creadores"}
        title={meta.title || "Cobra por vídeo. Tu precio, tu contenido."}
        intro={meta.intro || "Artistas y sellos publican campañas con su canción. Tú envías tu propuesta a las que te encajan, grabas a tu manera, lo publicas y cobras un precio fijo por cada vídeo verificado."}
      >
        <Link href="/registro" className="btn-primary btn-lg">
          Crear mi perfil <Arrow dir="up-right" />
        </Link>
        <Link href="/como-funciona" className="btn-secondary btn-lg">
          Ver cómo funciona
        </Link>
      </Hero>

      <Section n={1} eyebrow="Qué ganas" title="Lo que cambia" accent="respecto al clipping." intro="Cobras por vídeo publicado, no por views. Y compites contigo mismo, no con cuentas más grandes.">
        <Features
          items={[
            { title: "Precio fijo por vídeo", text: `Nada de cobrar por views. Propones tu precio y, si el artista lo acepta, lo cobras por cada vídeo que publicas siguiendo el brief, menos la comisión de Ritmya (${formatPct(fee)}).` },
            { title: "Cobras desde tu panel", text: `Cada vídeo suma a tu saldo cuando verificamos que está publicado. Te lo enviamos por transferencia: a Revolut, gratis; a otro banco, ${formatEur(commissions.bank_transfer_fee_eur, commissions.bank_transfer_fee_eur % 1 ? 2 : 0)} por cobro (PayPal, próximamente). Particular: sin factura. Autónomo o empresa: con tu factura. A los ${commissions.payout_wait_days} días lo cobras entero; antes (desde ${formatEur(commissions.early_payout_min_eur, 0)}), con un ${formatPct(commissions.early_payout_pct)} de gestión.` },
            { title: "Sin exclusividad", text: "Participas en las campañas que quieras y sigues trabajando con quien quieras." },
            { title: "Bolsa de premios", text: `Los 3 creadores cuyo mejor vídeo rinde más frente a su propia media de views se reparten el ${formatPct(commissions.prize_pool_pct)} de la campaña${Number(commissions.prize_pool_max_eur) > 0 ? ` (hasta ${Number(commissions.prize_pool_max_eur).toLocaleString("es-ES")} € por campaña)` : ""}. Si no ganas, cobras lo pactado igual.` },
            { title: "Sin esperas", text: "Cuando te aceptan, publicas en tu cuenta siguiendo el brief y pegas el enlace en tu panel. El artista lo revisa y, si hace falta, te pide rehacerlo." },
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
            { title: "Audiencia real", text: `Al menos ${formatInt(minimum.min_followers)} seguidores y una mediana de ${formatInt(minimum.min_avg_views)} views por vídeo en TikTok (últimos 6 meses). Lo comprobamos al leer tu cuenta.` },
          ]}
        />
      </Section>

      <Section n={3} eyebrow="Tu precio" title="Cómo calculamos" accent="tu precio.">
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="r-card space-y-4 p-7 text-lg leading-relaxed text-muted lg:col-span-7 sm:p-9" data-reveal>
            <p>
              Leemos las views de tus vídeos con canción de los últimos 30 días (al menos {pricing.min_videos}) y tomamos la <strong className="text-foreground">mediana</strong>, no la media: un vídeo viral aislado no debe fijar tu precio, ni para bien ni para mal.
            </p>
            <p>
              Precio = mediana de views × {cpm} por cada 1.000, redondeado {pricing.round_to_eur === 1 ? "al euro" : <>a múltiplos de {formatEur(pricing.round_to_eur)}</>} (entre {formatEur(pricing.min_eur)} y {formatEur(pricing.max_eur)}). En cada campaña propones entre el {formatPct(pricing.creator_min_pct)} y el {formatPct(pricing.creator_max_pct)} de ese precio.
            </p>
            <p>
              Ritmya se queda una comisión del {formatPct(fee)}: debajo de tu precio verás en pequeño lo que recibirás.
            </p>
          </div>
          <div className="r-card relative flex flex-col overflow-hidden p-7 lg:col-span-5 sm:p-9" data-reveal data-reveal-delay="120">
            <div aria-hidden className="absolute inset-0 bg-[radial-gradient(ellipse_80%_70%_at_100%_0%,color-mix(in_srgb,var(--brand)_18%,transparent),transparent_70%)]" />
            <p className="r-mono relative text-[11px] text-brand-ink">Ejemplo</p>
            <dl className="relative mt-8 space-y-6">
              {[
                ["Mediana de views", formatInt(EXAMPLE_VIEWS)],
                ["Tu precio por vídeo", formatEur(example)],
                ["Recibirás", formatEur(Math.round(example * (100 - fee)) / 100, Math.round(example * (100 - fee)) % 100 ? 2 : 0)],
              ].map(([k, v], i) => (
                <div key={k} className="flex items-baseline justify-between gap-4 border-b border-[var(--rule)] pb-4">
                  <dt className="r-mono text-[11px] text-muted">{k}</dt>
                  <dd className={`font-display text-4xl font-semibold tracking-tight ${i === 2 ? "text-brand-display" : ""}`}>{v}</dd>
                </div>
              ))}
            </dl>
            <p className="relative mt-6 text-sm text-muted">Y si tu vídeo es de los 3 que más rinden frente a su media, además, premio de la bolsa de la campaña.</p>
          </div>
        </div>
      </Section>

      <CtaBand title="Crea tu perfil" accent="en pocos minutos." text="Conecta tu TikTok y elige tus sonidos: tu precio sale de tus views. Revisamos tu perfil antes de activarlo." primary={{ href: "/registro", label: "Crear mi perfil" }} />
    </>
  );
}
