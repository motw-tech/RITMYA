import type { Metadata } from "next";
import Link from "next/link";
import { Arrow, CtaBand, Features, Hero, NumberedRows, Section } from "@/components/site/ui";
import { getCommissions, getPageMeta } from "@/lib/config";
import { formatEur, formatPct } from "@/lib/format";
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
    { n: 4, title: "Publicación", who: "Creador", text: "El creador graba a su manera, publica el vídeo en su cuenta con la canción de la campaña siguiendo el brief y pega el enlace en su panel. Un vídeo por campaña." },
    { n: 5, title: "Revisión", who: "Artista", text: "El artista (o Ritmya, si se lo encarga) revisa el vídeo: lo da por bueno o pide al creador que lo rehaga." },
    { n: 6, title: "Verificación", who: "Ritmya", text: "Comprobamos que el vídeo está publicado en la cuenta del creador, con la canción y dentro de las fechas. Si no cumple, no se paga." },
    { n: 7, title: "Cobro", who: "Creador", text: `Con el vídeo aprobado y verificado, el precio acordado menos la comisión de Ritmya (${formatPct(commissions.creator_fee_pct)}) pasa al saldo del creador y él pide el cobro desde su panel: por transferencia a su IBAN (gratis a Revolut; a otro banco, ${formatEur(commissions.bank_transfer_fee_eur, commissions.bank_transfer_fee_eur % 1 ? 2 : 0)} por cobro), sin factura si es particular y con factura si es autónomo o empresa. A los ${commissions.payout_wait_days} días lo cobra entero; si lo quiere antes (desde ${formatEur(commissions.early_payout_min_eur, 0)}), se descuenta un ${formatPct(commissions.early_payout_pct)} de gestión.` },
    { n: 8, title: "Bolsa de premios", who: "Ritmya", text: `El ${formatPct(commissions.prize_pool_pct)} de cada campaña (de lo que paga el artista) se reserva para premios${commissions.prize_pool_max_eur > 0 ? `, con un máximo de ${commissions.prize_pool_max_eur} € por campaña` : ""}. Al cerrarla, los 3 creadores cuyo mejor vídeo consigue más views al terminar la campaña en proporción a su media se llevan el ${formatPct(commissions.prize_first_pct)}, el ${formatPct(commissions.prize_second_pct)} y el ${formatPct(commissions.prize_third_pct)} de la campaña. Lo que no se adjudique vuelve al saldo del artista.` },
  ];
  return (
    <>
      <Hero
        eyebrow={meta.eyebrow || "Cómo funciona"}
        title={meta.title || "Del brief al cobro, sin esperas."}
        intro={meta.intro || "Del brief al cobro, cada paso tiene un responsable y queda registrado en la plataforma."}
      >
        <Link href="/precios" className="btn-secondary btn-lg">
          Ver precios <Arrow />
        </Link>
      </Hero>

      <Section n={1} eyebrow="El proceso" title="Siete pasos," accent="un responsable en cada uno." intro="Lo que pasa desde que el artista crea su campaña hasta que el creador cobra su vídeo.">
        <NumberedRows items={steps.map((s) => ({ title: s.title, tag: s.who, text: s.text }))} />
      </Section>

      <Section n={2} eyebrow="Garantías" title="Lo que protege" accent="a los dos lados.">
        <Features
          items={[
            { title: "El artista elige", text: "Decide qué creadores entran y solo paga los vídeos publicados que cumplen el brief." },
            { title: "El creador sabe lo que cobra", text: "El precio se acuerda en la propuesta, antes de grabar. Debajo de su precio ve lo que recibirá." },
            { title: "El dinero ya está", text: "Los vídeos se pagan con el presupuesto que el artista ya ha ingresado. Nadie trabaja a riesgo." },
          ]}
        />
      </Section>

      <CtaBand title="¿Listo para" accent="probarlo?" primary={{ href: "/registro", label: "Soy creador" }} secondary={{ href: "/registro?tipo=artista", label: "Soy artista o sello" }} />
    </>
  );
}
