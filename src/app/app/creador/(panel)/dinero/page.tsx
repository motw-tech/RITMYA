import Link from "next/link";
import { Banner, EmptyState, Notice, Panel, SectionTitle, StepCards, Tile } from "@/components/app/creator/ui";
import { getAccountAuth, requireRole } from "@/lib/auth";
import { getCommissions, getLegal, getPanelContent } from "@/lib/config";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMyCreator } from "@/lib/creators";
import { earningKindLabel, earningStatusText, getMyEarnings, payoutBreakdown, payoutStatusText } from "@/lib/money";
import { fillPanelText, PAYOUT_WHEN } from "@/lib/panel-content";
import { formatMoney } from "@/lib/pricing";
import { invoiceData } from "@/lib/creator/invoice";
import { ibanFixable } from "@/lib/creator/fiscal";
import { paysByPaypal } from "@/lib/creator/validation";
import type { FiscalInput } from "@/lib/creator/validation";
import { FiscalForm, InvoiceUpload, RequestPayoutButton } from "./MoneyForms";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { formatDateEs } from "@/lib/dates";

export const metadata = { title: "Mi dinero" };


export default async function CreatorMoney() {
  const s = await requireRole("creator");
  // Titular de Ritmya (Admin → Web → Legal): a su nombre van las facturas de autónomos y sociedades.
  const holder = (await getLegal()).holder_name?.trim() ?? "";
  const [bundle, panel, com, { earnings, payouts, summary }, access, flow] = await Promise.all([getMyCreator(s.userId), getPanelContent(), getCommissions(), getMyEarnings(s.userId), getAccountAuth(s), getCampaignFlow()]);
  // Cobro a 30 días sin comisión o anticipado con comisión (reunión del 06/11/2026).
  const waitDays = com.payout_wait_days;
  const feePct = com.early_payout_pct;
  const feeText = String(feePct).replace(".", ",");
  const { data: q } = await createAdminClient().rpc("creator_payout_quote", { p_creator: s.userId, p_wait_days: waitDays });
  const quoteRaw = (q ?? {}) as { matured_cents?: number; young_cents?: number; next_matures_at?: string | null };
  const matured = Number(quoteRaw.matured_cents ?? 0);
  const young = Number(quoteRaw.young_cents ?? 0);
  const earlyFee = Math.round((young * feePct) / 100);
  const earlyNet = matured + young - earlyFee;
  const fiscal = (bundle?.creator.fiscal ?? null) as Partial<FiscalInput> | null;
  const hasFiscal = !!fiscal?.tax_id;
  // Particulares: cobran por PayPal, sin factura (decisiones del 07/11/2026).
  const paypal = paysByPaypal(fiscal);
  const openPayout = payouts.find((p) => p.status === "requested" || p.status === "invoice_received");
  const minCents = Math.round(panel.payout_min_eur * 100);
  // Mínimo con el formato de los importes (sin decimales si es redondo: «25 €»; «1.000 €» con separador).
  const minText = formatMoney(minCents);
  const canRequest = hasFiscal && !openPayout && matured >= minCents;
  const canEarly = hasFiscal && !openPayout && young > 0 && matured + young >= minCents;
  // {payout_days} vale lo mismo que en Ayuda: el cobro se pide cuando se quiera; lo que cuenta es el plazo de pago desde la factura (#235).
  const fill = (t: string) => fillPanelText(t, { fee_pct: feePct, payout_wait: waitDays, payout_min: panel.payout_min_eur, payout_days: PAYOUT_WHEN, bonus_day: flow.bonus_day });
  const reason = !hasFiscal ? "Rellena tus datos de cobro primero." : openPayout ? "Ya tienes un cobro en curso." : matured < minCents ? (young ? `Aún no tienes ${minText} con ${waitDays} días.` : `Mínimo ${minText} disponibles.`) : undefined;
  const nextDate = quoteRaw.next_matures_at ? formatDateEs(quoteRaw.next_matures_at.slice(0, 10)) : null;
  const invoice = openPayout ? await invoiceData(openPayout) : null;

  return (
    <>
      <Banner icon="money" title="Mi" highlight="dinero" subtitle={`Cobras un precio fijo por cada vídeo publicado y verificado y, si quedas en el top 3 de una campaña, su premio. Pide el cobro cuando tengas ${minText} o más; te pagamos en un máximo de 15 días ${paypal ? "por PayPal" : "desde tu factura"}.`} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile icon="sparkles" label="Lo que has generado" value={formatMoney(summary.generated_cents)} hint="Desde que empezaste" tone="brand" />
        <Tile icon="check" label="Disponible para cobrar" value={formatMoney(summary.available_cents)} hint={summary.available_cents ? `${formatMoney(matured)} sin comisión ya · el resto, a los ${waitDays} días` : `Mínimo ${minText} por cobro`} tone="ok" />
        <Tile
          icon="clock"
          label="Pendiente"
          value={formatMoney(summary.pending_cents + summary.awaiting_publication_cents)}
          hint={
            [
              summary.pending_bonus_cents ? `${formatMoney(summary.pending_bonus_cents)} de bonus a ${flow.bonus_day} días` : "",
              summary.awaiting_publication_cents ? `${formatMoney(summary.awaiting_publication_cents)} al verificar tu publicación` : "",
              summary.in_review_cents ? `${formatMoney(summary.in_review_cents)} en borradores en revisión` : "",
              summary.bonus_possible_cents ? `hasta ${formatMoney(summary.bonus_possible_cents)} de bonus por vídeo en juego` : "",
              summary.reserved_cents ? `+ ${formatMoney(summary.reserved_cents)} reservado en tu cobro` : "",
            ].filter(Boolean).join(" · ") || "Pendiente de verificar y retenido"
          }
        />
        <Tile icon="invoice" label="Ya pagado (neto)" value={formatMoney(summary.paid_cents)} hint={summary.requested_cents ? `${formatMoney(summary.requested_cents)} netos en proceso` : "Transferido a tu cuenta"} />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <Panel>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <SectionTitle icon="money">Pedir un cobro</SectionTitle>
                <p className="text-sm text-subtle">{fill(panel.payout_note)}</p>
              </div>
              <RequestPayoutButton disabled={!canRequest} reason={reason} label={`Cobrar ${formatMoney(matured)}`} />
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-ok/30 bg-ok/5 px-4 py-3 text-sm">
                <p className="text-[11px] uppercase tracking-wide text-dim">Sin comisión</p>
                <p className="font-display text-lg font-extrabold text-ok">{formatMoney(matured)}</p>
                <p className="mt-1 text-xs text-subtle">El dinero que ya lleva {waitDays} días en tu saldo se cobra entero.{young ? ` Te quedan ${formatMoney(young)} por cumplir los ${waitDays} días${nextDate ? ` (el primero, el ${nextDate})` : ""}.` : ""}</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[.03] px-4 py-3 text-sm">
                <p className="text-[11px] uppercase tracking-wide text-dim">Cobro anticipado</p>
                <p className="font-display text-lg font-extrabold">{formatMoney(earlyNet)}</p>
                <p className="mt-1 text-xs text-subtle">Todo ya: se descuenta un {feeText} % de gestión solo de lo que aún no tiene {waitDays} días ({earlyFee ? `−${formatMoney(earlyFee)}` : "0 €"}).</p>
                <div className="mt-2"><RequestPayoutButton early secondary disabled={!canEarly} reason={!canEarly && !openPayout && hasFiscal && young === 0 ? "No tienes nada pendiente de cumplir los días." : undefined} label="Cobrar ahora" /></div>
              </div>
            </div>
            {openPayout && invoice && (
              <div className="mt-4 space-y-3">
                <Notice tone={openPayout.status === "requested" && !paypal ? "warn" : "ok"} title={`Cobro ${invoice.reference} de ${formatMoney(invoice.amount_cents)} · ${payoutStatusText(openPayout)}`}>
                  {paypal
                    ? `Te lo enviamos por PayPal a ${openPayout.destination ?? fiscal?.paypal_email ?? "tu cuenta"}: normalmente te llega en 24–48 h (como máximo, 15 días) y te avisamos por email. No necesitas factura.`
                    : openPayout.status === "requested"
                    ? fill(panel.invoice_note)
                    : `Tenemos tu factura${openPayout.invoice_number ? ` nº ${openPayout.invoice_number}` : ""}. Te pagamos como tarde el ${invoice.due ? formatDateEs(invoice.due) : "día 15 desde que la recibimos"} y te avisamos por email.`}
                </Notice>
                {!paypal && <InvoiceDataBlock data={invoice} fiscal={fiscal} payoutId={openPayout.id} />}
                {/* En remesa o con transferencia iniciada la factura ya justifica el pago: no se sustituye (D1-7). */}
                {paypal ? null : openPayout.batch_id || openPayout.transfer_provider_ref ? (
                  <p className="text-xs text-subtle">Tu cobro ya está en proceso de pago, así que no se puede cambiar la factura. Si tiene algún error, escríbenos desde Ayuda.</p>
                ) : (
                  <InvoiceUpload payoutId={openPayout.id} userId={s.userId} replacing={openPayout.status === "invoice_received"} />
                )}
              </div>
            )}
          </Panel>

          <Panel>
            <SectionTitle icon="invoice">Tus datos de cobro</SectionTitle>
            {!hasFiscal && <p className="mb-4 text-sm text-subtle">Los necesitamos para pagarte: van en tu factura y en la transferencia.</p>}
            <FiscalForm initial={fiscal} hasPassword={access.hasPassword} openPayout={!!openPayout && !ibanFixable(openPayout)} ibanReturned={!!openPayout && ibanFixable(openPayout)} />
          </Panel>

          <Panel>
            <SectionTitle icon="videos">Movimientos</SectionTitle>
            {earnings.length ? (
              <ul className="divide-y divide-white/10 text-sm">
                {earnings.map((e) => (
                  <li key={e.id} className="flex items-center gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{e.kind === "adjustment" ? (e.amount_cents >= 0 ? "Añadido por Ritmya" : "Retirado por Ritmya") : earningKindLabel[e.kind]}{e.campaign_name ? ` · ${e.campaign_name}` : ""}</p>
                      <p className="text-xs text-subtle">{formatDateEs(e.created_at)}{e.sound ? ` · ${e.sound}` : ""}{e.description ? ` · ${e.description}` : ""}</p>
                    </div>
                    <span className={`text-xs ${e.status === "available" && !e.payout_id ? "text-ok" : e.status === "paid" || e.payout_id ? "text-subtle" : e.status === "cancelled" ? "text-danger" : "text-warn"}`}>{earningStatusText(e)}</span>
                    <span className={`w-20 text-right font-semibold ${e.amount_cents < 0 ? "text-danger" : ""}`}>{formatMoney(e.amount_cents)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon="money" title="Aún no hay movimientos" text="Aquí aparecerá cada vídeo aprobado, cada premio y lo que generen tus referidos." action={<Link href="/app/creador/campanas" className="btn-secondary text-xs">Ver campañas</Link>} />
            )}
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel>
            <SectionTitle icon="clock">Historial de cobros</SectionTitle>
            {payouts.length ? (
              <ul className="divide-y divide-white/10 text-sm">
                {payouts.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{formatMoney(payoutBreakdown(p).net_cents)}{p.fee_cents ? <span className="ml-1 text-xs font-normal text-dim">({payoutBreakdown(p).text})</span> : null}</p>
                      <p className="text-xs text-subtle">Pedido el {formatDateEs(p.requested_at)}{p.paid_at ? ` · pagado el ${formatDateEs(p.paid_at)}` : ""}{p.admin_note ? ` · ${p.admin_note}` : ""}</p>
                    </div>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${p.status === "paid" ? "bg-ok/15 text-ok" : p.status === "rejected" ? "bg-danger/15 text-danger" : "bg-warn/15 text-warn"}`}>{payoutStatusText(p)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-subtle">Aún no has cobrado nada. Tu primer cobro llegará cuando tengas {minText} disponibles.</p>
            )}
          </Panel>

          <Panel>
            <SectionTitle icon="help">Cómo funciona el cobro</SectionTitle>
            <StepCards
              cols={2}
              steps={[
                flow.pay_on === "publication"
                  ? { n: "1", title: "Vídeo publicado", text: `Cuando verificamos la publicación de tu vídeo aprobado, su precio fijo pasa a tu saldo disponible. Los premios de la bolsa, al cerrar la campaña.` }
                  : { n: "1", title: "Vídeo aprobado", text: "Su precio fijo pasa a tu saldo disponible. Los premios de la bolsa, al cerrar la campaña." },
                { n: "2", title: "Pide el cobro", text: `Cuando quieras, en cuanto tengas ${minText} o más. Lo que lleva ${waitDays} días en tu saldo, entero; antes, se descuenta un ${feeText} % de esa parte.` },
                ...(paypal
                  ? [
                      { n: "3", title: "Sin factura", text: "Como particular no tienes que enviarnos nada: con tus datos de cobro es suficiente." },
                      { n: "4", title: "PayPal", text: "Normalmente te llega en 24–48 h a tu cuenta de PayPal (como máximo, 15 días).", tone: "ok" as const },
                    ]
                  : [
                      { n: "3", title: "Sube tu factura", text: `Por el importe que recibes y a nombre de ${holder || "la empresa titular de Ritmya"}: junto al cobro te damos sus datos y una plantilla.` },
                      { n: "4", title: "Transferencia", text: "En un máximo de 15 días desde tu factura.", tone: "ok" as const },
                    ]),
              ]}
            />
            {!paypal && <p className="mt-3 text-xs text-subtle">
              ¿Dudas con la factura? En <Link href="/app/creador/ayuda" className="text-brand hover:underline">Ayuda</Link> te explicamos qué debe llevar.
            </p>}
          </Panel>
        </div>
      </div>
    </>
  );
}

/** Datos para la factura del cobro abierto (#38): a quién, importe exacto, concepto y nota de IVA/IRPF. */
function InvoiceDataBlock({ data, fiscal, payoutId }: { data: Awaited<ReturnType<typeof invoiceData>>; fiscal: Partial<FiscalInput> | null; payoutId: string }) {
  const row = (k: string, v: React.ReactNode) => (
    <div className="flex flex-wrap justify-between gap-x-4 py-1.5"><dt className="text-subtle">{k}</dt><dd className="text-right font-medium">{v}</dd></div>
  );
  return (
    <div className="rounded-xl border border-white/10 bg-white/[.03] p-4 text-sm">
      <p className="mb-2 text-xs font-bold uppercase tracking-wide">Datos para tu factura</p>
      {data.incomplete ? (
        <p className="text-subtle">Estamos completando nuestros datos fiscales. Escríbenos desde Ayuda y te los enviamos por email para que puedas emitir la factura.</p>
      ) : (
        <dl className="divide-y divide-white/10">
          {row("A nombre de", data.to.name)}
          {row("NIF", data.to.nif)}
          {row("Domicilio", data.to.address)}
          {row("Importe", <span className="text-ok">{(data.amount_cents / 100).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: "always" })} €</span>)}
          {row("Concepto", data.concept)}
          {row("Referencia", data.reference)}
        </dl>
      )}
      <p className="mt-3 text-xs text-subtle">
        {fiscal?.is_company
          ? "Como empresa, emite la factura con tu razón social y CIF. "
          : "Emite la factura con tu nombre, NIF y dirección. "}
        {fiscal?.vat_registered
          ? "Si tu factura debe llevar IVA o retención de IRPF, escríbenos antes de emitirla y te confirmamos cómo hacerla."
          : "Si no estás dado de alta como autónomo y no sabes si puedes facturar, consúltanos antes desde Ayuda."}
      </p>
      {!data.incomplete && (
        <Link href={`/app/creador/factura/${payoutId}`} target="_blank" className="btn-secondary mt-3 text-xs">Abrir la plantilla de factura</Link>
      )}
    </div>
  );
}
