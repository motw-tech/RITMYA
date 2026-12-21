import type { Metadata } from "next";
import Link from "next/link";
import { Arrow, CtaBand, Features, Hero, NumberedRows, Section } from "@/components/site/ui";
import { getCommissions, getPageMeta } from "@/lib/config";
import { formatEur, formatPct } from "@/lib/format";
import { pageMetadata } from "@/lib/seo";
import { getCampaignFlow } from "@/lib/campaign-settings";

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata("como-funciona", {
    title: "Cómo funciona",
    description: "El flujo de una campaña en Ritmya: campaña, propuestas de los influencers, aceptación, publicación del vídeo, aprobación y cobro, con los plazos de cada paso.",
    path: "/como-funciona",
  });
}

/*
  Solo se describe lo que hace hoy la plataforma: propuesta → aceptar/contraofertar/rechazar → publicación con el enlace →
  aprobación (se paga al aprobar) → saldo y cobro. Campañas de un mes como mucho; plazos de Parámetros (auditoría de Joan, 05/12/2026).
*/
export default async function ComoFuncionaPage() {
  const [commissions, meta, flow] = await Promise.all([getCommissions(), getPageMeta("como-funciona"), getCampaignFlow()]);
  const steps = [
    { n: 1, title: "Campaña", who: "Artista", text: `El artista crea su cuenta y su campaña: canción (el sound de TikTok), formato, qué se pide y qué no, hashtags y presupuesto. Ritmya la revisa y la publica; cada campaña dura como mucho un mes.` },
    { n: 2, title: "Propuestas", who: "Influencers", text: "Los influencers ven la campaña en su panel y envían una propuesta con su precio por vídeo, dentro del rango que les asignamos según su alcance. Antes de enviarla ven lo que van a recibir." },
    { n: 3, title: "Aceptación", who: "Artista", text: `El artista acepta la propuesta, hace una contraoferta o la rechaza. Una contraoferta se responde en ${flow.counter_hours} h; si no, el influencer sale. Aceptar compromete ese precio, pero el dinero no sale todavía.` },
    { n: 4, title: "Publicación", who: "Influencer", text: `El influencer tiene ${flow.publish_days * 24} h para publicar el vídeo en su cuenta con la canción, siguiendo el brief, y pegar el enlace. Comprobamos que es de su cuenta. Si se le pasa, el artista tiene ${flow.extend_window_hours} h para darle ${flow.extend_hours} h más (una vez); si no, sale de la campaña y su dinero queda libre.` },
    { n: 5, title: "Aprobación", who: "Artista", text: `El artista (o Ritmya, si se lo encarga) tiene ${flow.review_hours} h para aprobar el vídeo o pedir cambios; si no responde, queda aprobado. Lo aprobado es definitivo y en ese momento se paga.` },
    { n: 6, title: "Cobro", who: "Influencer", text: `Lo que recibe por el vídeo pasa a su saldo al aprobarse, ya con el ${formatPct(commissions.creator_fee_pct)} de gestión descontado, y lo retira desde su panel: entero a los ${commissions.payout_wait_days} días o con un ${formatPct(commissions.early_payout_pct)} si lo quiere antes (desde ${formatEur(commissions.early_payout_min_eur, 0)}). A Revolut, gratis; a otro banco, ${formatEur(commissions.bank_transfer_fee_eur, commissions.bank_transfer_fee_eur % 1 ? 2 : 0)} por cobro. Si borra o archiva el vídeo, no puede retirar ese dinero hasta que lo vuelva a publicar.` },
    { n: 7, title: "Bolsa de premios", who: "Ritmya", text: `El ${formatPct(commissions.prize_pool_pct)} de cada campaña (de lo que paga el artista) se reserva para premios${commissions.prize_pool_max_eur > 0 ? `, con un máximo de ${commissions.prize_pool_max_eur} € por campaña` : ""}. ${flow.prize_settle_days} días después del cierre, los 3 vídeos que más rinden frente a la mediana de views de su influencer (al menos ×${flow.prize_min_ratio.toLocaleString("es-ES")}) se llevan el ${formatPct(commissions.prize_first_pct)}, el ${formatPct(commissions.prize_second_pct)} y el ${formatPct(commissions.prize_third_pct)} de la campaña. Lo que no se adjudique vuelve al saldo del artista.` },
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

      <Section n={1} eyebrow="El proceso" title="Siete pasos," accent="un responsable en cada uno." intro="Lo que pasa desde que el artista crea su campaña hasta que el influencer cobra su vídeo.">
        <NumberedRows items={steps.map((s) => ({ title: s.title, tag: s.who, text: s.text }))} />
      </Section>

      <Section n={2} eyebrow="Garantías" title="Lo que protege" accent="a los dos lados.">
        <Features
          items={[
            { title: "El artista elige", text: "Decide a qué influencer paga y cuánto, y su dinero no sale hasta que aprueba el vídeo." },
            { title: "El influencer sabe lo que cobra", text: "El precio se acuerda en la propuesta, antes de grabar. Debajo de su precio ve lo que recibirá." },
            { title: "Plazos para todos", text: "Cada paso tiene su plazo y se cumple solo: nadie se queda esperando ni con el dinero bloqueado." },
          ]}
        />
      </Section>

      <CtaBand title="¿Listo para" accent="probarlo?" primary={{ href: "/registro", label: "Empezar a cobrar" }} secondary={{ href: "/registro?tipo=artista", label: "Soy artista" }} />
    </>
  );
}
