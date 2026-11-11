import type { Metadata } from "next";
import Link from "next/link";
import { CtaBand, Features, Hero, Section } from "@/components/site/ui";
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
  return (
    <>
      <Hero
        eyebrow={meta.eyebrow || "Para creadores"}
        title={meta.title || "Cobra por vídeo. Tu precio, tu contenido."}
        intro={meta.intro || "Artistas y sellos publican campañas con su canción. Tú envías tu propuesta a las que te encajan, grabas a tu manera, lo publicas y cobras un precio fijo por cada vídeo verificado."}
      >
        <Link href="/registro" className="btn-primary">
          Crear mi perfil
        </Link>
        <Link href="/como-funciona" className="btn-secondary">
          Ver cómo funciona
        </Link>
      </Hero>

      <Section eyebrow="Qué ganas" title="Lo que cambia respecto al clipping">
        <Features
          items={[
            { title: "Precio fijo por vídeo", text: "Nada de cobrar por views. Propones tu precio y, si el artista lo acepta, lo cobras por cada vídeo que publicas siguiendo el brief, menos la comisión de Ritmya." },
            { title: "Cobras desde tu panel", text: `Cada vídeo suma a tu saldo cuando verificamos que está publicado. Si eres particular, te pagamos por PayPal sin factura; si eres autónomo o empresa, por transferencia con tu factura. A los ${commissions.payout_wait_days} días lo cobras entero; si lo quieres antes, se descuenta un ${formatPct(commissions.early_payout_pct)} de gestión, y lo ves antes de pedirlo.` },
            { title: "Sin exclusividad", text: "Participas en las campañas que quieras. Sigues trabajando con quien quieras." },
            { title: "Bolsa de premios", text: `En cada campaña con bolsa, los 3 creadores cuyo mejor vídeo rinde más frente a su propia media de views al terminar la campaña se reparten el ${formatPct(commissions.prize_pool_pct)} de la campaña. Compites contigo mismo, no con cuentas más grandes; y si no ganas, cobras lo pactado igual.` },
            { title: "Sin esperas", text: "Sin borradores ni revisiones previas: cuando te aceptan, publicas el vídeo en tu cuenta siguiendo el brief y pegas el enlace en tu panel." },
            { title: "Tu perfil es tu escaparate", text: "Los artistas ven tus métricas reales, tu nicho y tu portfolio antes de aceptar tu propuesta." },
          ]}
        />
      </Section>

      <Section eyebrow="Requisitos" title="Qué pedimos para entrar">
        <ul className="grid gap-4 md:grid-cols-3">
          {[
            `Cuenta activa en ${platformsSentence()}, con vídeos publicados recientemente.`,
            "Contenido con cara: tú delante de la cámara, no edits anónimos.",
            // Mínimo de Admin → Parámetros (el mismo que comprueba el alta). Por ahora solo cuenta TikTok.
            `Al menos ${formatInt(minimum.min_followers)} seguidores y una mediana de ${formatInt(minimum.min_avg_views)} views por vídeo en TikTok (últimos 6 meses). Lo comprobamos al leer tu cuenta.`,
          ].map((t) => (
            <li key={t} className="card text-sm text-muted">
              {t}
            </li>
          ))}
        </ul>
      </Section>

      <Section eyebrow="Tu precio" title="Cómo calculamos el precio sugerido">
        <div className="grid gap-6 md:grid-cols-2">
          <div className="card">
            <p className="text-muted">
              Leemos las views de tus vídeos de los últimos 6 meses (al menos {pricing.min_videos}) y tomamos la <strong className="text-foreground">mediana</strong>, no la media: un vídeo viral aislado no debe fijar tu precio, ni para bien ni para mal.
            </p>
            <p className="mt-3 text-muted">
              Precio sugerido = mediana de views × {cpm} por cada 1.000. Lo redondeamos {pricing.round_to_eur === 1 ? "al euro" : <>a múltiplos de {formatEur(pricing.round_to_eur)}</>} (entre {formatEur(pricing.min_eur)} y {formatEur(pricing.max_eur)}) y en cada campaña propones tu precio entre el {formatPct(pricing.creator_min_pct)} y el {formatPct(pricing.creator_max_pct)} del sugerido. Ritmya se queda una comisión del {formatPct(commissions.creator_fee_pct)}: si propones 100 €, recibes 90 €, y lo ves antes de enviar la propuesta.
            </p>
          </div>
          <div className="card bg-brand-soft">
            <p className="eyebrow">Ejemplo</p>
            <p className="mt-2 text-3xl font-bold">
              {formatInt(EXAMPLE_VIEWS)} views → {formatEur(example)} por vídeo
            </p>
            <p className="mt-2 text-sm text-muted">Si propones ese precio, recibes el 90 %. Además, si tu vídeo es de los 3 que más rinden frente a su media, ganas un premio de la bolsa de la campaña.</p>
          </div>
        </div>
      </Section>

      <CtaBand title="Crea tu perfil en pocos minutos" text="Conecta tu TikTok y elige tu nicho: tu precio sale de tus views. Revisamos tu perfil antes de activarlo." primary={{ href: "/registro", label: "Crear mi perfil" }} />
    </>
  );
}
