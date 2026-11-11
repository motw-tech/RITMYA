import type { Metadata } from "next";
import Link from "next/link";
import { CtaBand, Hero, Section } from "@/components/site/ui";
import { getCommissions, getPageMeta } from "@/lib/config";
import { formatPct } from "@/lib/format";
import { pageMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata("como-funciona", {
    title: "Cómo funciona",
    description: "El flujo de una campaña en Ritmya: campaña, propuestas de los creadores, aceptación, publicación del vídeo, verificación y cobro.",
    path: "/como-funciona",
  });
}

/*
  Solo se describe lo que hace hoy la plataforma (reunión del 07/11/2026): propuesta → aceptar/contraofertar/rechazar →
  publicación con el enlace (sin borradores) → verificación → saldo y cobro. Campañas de un mes.
*/
export default async function ComoFuncionaPage() {
  const [commissions, meta] = await Promise.all([getCommissions(), getPageMeta("como-funciona")]);
  const steps = [
    { n: 1, title: "Campaña", who: "Artista", text: "El artista crea su cuenta y su campaña: canción, tipo de vídeo, qué se pide y qué no, hashtags y presupuesto. Ritmya la revisa y la publica; cada campaña dura un mes." },
    { n: 2, title: "Propuestas", who: "Creadores", text: "Los creadores ven la campaña en su panel y envían una propuesta con su precio por vídeo." },
    { n: 3, title: "Aceptación", who: "Artista", text: "El artista acepta la propuesta, hace una contraoferta o la rechaza. Aceptar compromete ese precio con cargo a su saldo." },
    { n: 4, title: "Publicación", who: "Creador", text: "El creador graba a su manera, publica el vídeo en su cuenta con la canción de la campaña siguiendo el brief y pega el enlace en su panel. Sin borradores ni esperas." },
    { n: 5, title: "Verificación", who: "Ritmya", text: "Comprobamos que el vídeo está publicado en la cuenta del creador, con la canción y dentro de las fechas. Si no cumple, no se paga." },
    { n: 6, title: "Cobro", who: "Creador", text: `Con el vídeo verificado, el precio acordado menos la comisión de Ritmya (${formatPct(commissions.creator_fee_pct)}) pasa al saldo del creador y él pide el cobro desde su panel: por PayPal si es particular, por transferencia con factura si es autónomo o empresa. A los ${commissions.payout_wait_days} días lo cobra entero; si lo quiere antes, se descuenta un ${formatPct(commissions.early_payout_pct)} de gestión.` },
    { n: 7, title: "Bolsa de premios", who: "Ritmya", text: `El ${formatPct(commissions.prize_pool_pct)} de cada campaña (de lo que paga el artista) se reserva para premios. Al cerrarla, los 3 creadores cuyo mejor vídeo consigue más views al terminar la campaña en proporción a su media se llevan el ${formatPct(commissions.prize_first_pct)}, el ${formatPct(commissions.prize_second_pct)} y el ${formatPct(commissions.prize_third_pct)} de la campaña. Lo que no se adjudique vuelve al saldo del artista.` },
  ];
  return (
    <>
      <Hero
        eyebrow={meta.eyebrow || "Cómo funciona"}
        title={meta.title || "Del brief al cobro, sin esperas."}
        intro={meta.intro || "Del brief al cobro, cada paso tiene un responsable y queda registrado en la plataforma."}
      >
        <Link href="/precios" className="btn-secondary">
          Ver precios
        </Link>
      </Hero>

      <Section>
        <ol className="space-y-4">
          {steps.map((s) => (
            <li key={s.n} className="card flex gap-5">
              <span className="font-display shrink-0 text-3xl font-bold text-brand-display" aria-hidden>
                {String(s.n).padStart(2, "0")}
              </span>
              <div className="flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-lg font-semibold">
                    <span className="sr-only">Paso {s.n}: </span>
                    {s.title}
                  </h2>
                  <span className="text-xs text-muted">{s.who}</span>
                </div>
                <p className="mt-1 text-sm text-muted">{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="card mt-8 bg-brand-soft">
          <h3 className="font-semibold">Lo que protege a los dos lados</h3>
          <ul className="mt-2 space-y-1 text-sm text-muted">
            <li>• El artista elige qué creadores entran y solo paga los vídeos publicados que cumplen el brief.</li>
            <li>• El creador sabe lo que cobra antes de grabar: el precio se acuerda en la propuesta.</li>
            <li>• Los vídeos se pagan con el presupuesto que el artista ya ha ingresado.</li>
          </ul>
        </div>
      </Section>

      <CtaBand title="¿Listo para probarlo?" primary={{ href: "/registro", label: "Soy creador" }} secondary={{ href: "/registro?tipo=artista", label: "Soy artista o sello" }} />
    </>
  );
}
