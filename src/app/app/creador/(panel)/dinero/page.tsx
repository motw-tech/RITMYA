import Link from "next/link";
import { Icon } from "@/components/app/icons";
import { Banner, EmptyState, Notice, Panel, SectionTitle, Tile } from "@/components/app/creator/ui";
import { getAccountAuth, requireRole } from "@/lib/auth";
import { getMyCreator } from "@/lib/creators";
import { earningKindLabel, earningStatusText, getMyEarnings, payoutBreakdown, payoutStatusText } from "@/lib/money";
import { fillPanelText, PAYOUT_WHEN } from "@/lib/panel-content";
import { formatMoney } from "@/lib/pricing";
import { invoiceData } from "@/lib/creator/invoice";
import { ibanFixable, maskIban } from "@/lib/creator/fiscal";
import { getPayoutState } from "@/lib/creator/payout-state";
import type { FiscalInput } from "@/lib/creator/validation";
import { FiscalForm, InvoiceUpload, RequestPayoutButton } from "./MoneyForms";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { formatDateEs } from "@/lib/dates";
import { isAppRequest } from "@/lib/in-app";
import { AppPayoutRules, AppWallet } from "./AppWallet";

export const metadata = { title: "Mi dinero" };

/** Importe como en los textos de cobro del 17/11/2026: «50€», «2,5€». */
const eurShort = (n: number) => `${String(n).replace(".", ",")}€`;


export default async function CreatorMoney() {
  const s = await requireRole("creator");
  const [bundle, { earnings, payouts, summary }, access, flow] = await Promise.all([getMyCreator(s.userId), getMyEarnings(s.userId), getAccountAuth(s), getCampaignFlow()]);
  // Reglas del cobro (sin comisión a los N días, anticipado, IBAN, Revolut…): las mismas que la hoja de saldo de la app.
  const state = await getPayoutState(s.userId, bundle?.creator.fiscal, payouts);
  const { panel, com, waitDays, feePct, matured, young, earlyFee, fiscal, hasFiscal, revolut, bankFee, bankFeeCents, maturedNet, earlyNet, noInvoice, openPayout, minText, canRequest, canEarly, earlyReason, reason, nextMaturesAt } = state;
  const feeText = String(feePct).replace(".", ",");
  const bankFeeText = formatMoney(bankFeeCents);
  // Particulares: sin factura (07/11/2026). Los cobros que se pidieron por PayPal antes del 17/11 se pagan por PayPal.
  const paypal = openPayout?.method === "paypal";
  // {payout_days} vale lo mismo que en Ayuda: el cobro se pide cuando se quiera; lo que cuenta es el plazo de pago desde la factura (#235).
  const fill = (t: string) => fillPanelText(t, { fee_pct: feePct, payout_wait: waitDays, payout_min: panel.payout_min_eur, payout_days: PAYOUT_WHEN, bonus_day: flow.bonus_day, early_min: com.early_payout_min_eur, bank_fee: com.bank_transfer_fee_eur });
  const nextDate = nextMaturesAt ? formatDateEs(nextMaturesAt.slice(0, 10)) : null;
  const invoice = openPayout ? await invoiceData(openPayout) : null;
  // Cobro en curso: estado, datos para la factura y subirla (el mismo bloque en la web y en la app).
  const openBlock = openPayout && invoice ? (
      <div className="space-y-3">
        <Notice tone={openPayout.status === "requested" && !paypal && !noInvoice ? "warn" : "ok"} title={`Cobro ${invoice.reference} de ${formatMoney(invoice.amount_cents)} · ${payoutStatusText(openPayout)}`}>
          {paypal
            ? `Te lo enviamos por PayPal a ${openPayout.destination ?? fiscal?.paypal_email ?? "tu cuenta"}: normalmente te llega en 24–48 h (como máximo, 15 días) y te avisamos por email. No necesitas factura.`
            : noInvoice
            ? `Te lo enviamos por transferencia a tu IBAN${openPayout.destination ? ` ${maskIban(openPayout.destination)}` : ""} en un máximo de 15 días y te avisamos por email. Como particular, no necesitas factura.`
            : openPayout.status === "requested"
            ? fill(panel.invoice_note)
            : `Tenemos tu factura${openPayout.invoice_number ? ` nº ${openPayout.invoice_number}` : ""}. Te pagamos como tarde el ${invoice.due ? formatDateEs(invoice.due) : "día 15 desde que la recibimos"} y te avisamos por email.`}
        </Notice>
        {!paypal && !noInvoice && <InvoiceDataBlock data={invoice} fiscal={fiscal} payoutId={openPayout.id} />}
        {/* En remesa o con transferencia iniciada la factura ya justifica el pago: no se sustituye (D1-7). */}
        {paypal || noInvoice ? null : openPayout.batch_id || openPayout.transfer_provider_ref ? (
          <p className="text-xs text-subtle">Tu cobro ya está en proceso de pago, así que no se puede cambiar la factura. Si tiene algún error, escríbenos desde Ayuda.</p>
        ) : (
          <InvoiceUpload payoutId={openPayout.id} userId={s.userId} replacing={openPayout.status === "invoice_received"} />
        )}
      </div>
  ) : null;

  // App de iOS (especificación de RITMYA, Mi cartera): total y desglose, los dos cobros, dónde cobra, datos de cobro,
  // movimientos, facturas y cobros, y cómo funciona.
  if (await isAppRequest()) {
    return (
      <div className="space-y-6">
        <AppWallet summary={summary} state={state} openPayoutBlock={openBlock ? <div className="vz-app-card p-4">{openBlock}</div> : null} />
        <section className="vz-app-card px-4 py-4" aria-labelledby="datos-titulo">
          <span id="datos" className="block scroll-mt-24" aria-hidden="true" />
          <h2 id="datos-titulo" className="mb-3 text-lg font-extrabold">Datos de cobro</h2>
          {!hasFiscal && <p className="mb-4 text-sm text-muted">Los necesitamos para pagarte: van en tu factura y en la transferencia.</p>}
          <FiscalForm initial={fiscal} bankFeeText={bankFeeText} hasPassword={access.hasPassword} openPayout={!!openPayout && !ibanFixable(openPayout)} ibanReturned={!!openPayout && ibanFixable(openPayout)} />
        </section>
        <section className="vz-app-card px-4 py-4" aria-labelledby="mov-titulo">
          <h2 id="mov-titulo" className="mb-2 text-lg font-extrabold">Movimientos</h2>
          {earnings.length ? (
            <ul className="divide-y divide-border text-sm">
              {earnings.slice(0, 30).map((e) => (
                <li key={e.id} className="flex items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{e.kind === "adjustment" ? (e.amount_cents >= 0 ? "Añadido por Ritmya" : "Retirado por Ritmya") : earningKindLabel[e.kind]}{e.campaign_name ? ` · ${e.campaign_name}` : ""}</p>
                    <p className="text-xs text-muted">{formatDateEs(e.created_at)} · {earningStatusText(e)}</p>
                  </div>
                  <span className={`shrink-0 whitespace-nowrap font-bold tabular-nums ${e.amount_cents < 0 ? "text-danger" : ""}`}>{formatMoney(e.amount_cents)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Aquí aparecerá cada vídeo aprobado, cada premio y lo que generen tus referidos.</p>
          )}
        </section>
        <section className="vz-app-card px-4 py-4" aria-labelledby="cobros-titulo">
          <h2 id="cobros-titulo" className="mb-2 text-lg font-extrabold">Facturas y cobros</h2>
          {payouts.length ? (
            <ul className="divide-y divide-border text-sm">
              {payouts.map((p) => (
                <li key={p.id} className="flex items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold tabular-nums">{formatMoney(payoutBreakdown(p).net_cents)}</p>
                    <p className="text-xs text-muted">Pedido el {formatDateEs(p.requested_at)}{p.paid_at ? ` · pagado el ${formatDateEs(p.paid_at)}` : ""}</p>
                  </div>
                  <span className={`vz-app-tag ${p.status === "paid" ? "vz-app-tag-ok" : p.status === "rejected" ? "vz-app-tag-danger" : "vz-app-tag-review"}`}>{payoutStatusText(p)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Aún no has cobrado nada.</p>
          )}
        </section>
        <AppPayoutRules state={state} />
      </div>
    );
  }

  return (
    <>
      <Banner icon="money" title="Mi" highlight="dinero" subtitle={`Cobras un precio fijo por cada vídeo publicado y verificado y, si quedas en el top 3 de una campaña, su premio. Pide el cobro cuando tengas ${minText} o más; te pagamos por transferencia en un máximo de 15 días${noInvoice ? "" : " desde tu factura"}.`} />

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
              summary.in_review_cents ? `${formatMoney(summary.in_review_cents)} en vídeos en revisión` : "",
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
            {/* Título y botón en la misma fila; el texto de mínimos debajo, a todo el ancho (si no, empuja el botón abajo). */}
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
              <SectionTitle icon="money">Pedir un cobro</SectionTitle>
              <div className="ml-auto"><RequestPayoutButton disabled={!canRequest} reason={reason} label={`Cobrar ${formatMoney(maturedNet)}`} /></div>
            </div>
            <p className="mt-1 text-sm text-subtle">Mínimo {eurShort(panel.payout_min_eur)} de saldo para retirar sin comisión y {eurShort(com.early_payout_min_eur)} para el cobro anticipado.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-ok/30 bg-ok/5 px-4 py-3 text-sm">
                <p className="text-xs font-medium text-dim">Sin comisión</p>
                <p className="text-lg font-semibold text-ok">{formatMoney(maturedNet)}</p>
                <p className="mt-1 text-xs text-subtle">Todas las campañas que has hecho hace más de {waitDays} días. Sin comisión.{bankFee && matured ? ` (−${bankFeeText} de transferencia)` : ""}{young ? ` ${formatMoney(young)} aún no tienen ${waitDays} días${nextDate ? ` (los primeros, el ${nextDate})` : ""}.` : ""}</p>
              </div>
              <div className="rounded-xl border border-border bg-foreground/[0.03] px-4 py-3 text-sm">
                <p className="text-xs font-medium text-dim">Cobro anticipado</p>
                <p className="text-lg font-semibold">{formatMoney(earlyNet)}</p>
                <p className="mt-1 text-xs text-subtle">Todo el saldo de golpe con un {feeText}% de comisión (la comisión se cobra únicamente de las campañas que has hecho hace menos de {waitDays} días).{earlyFee ? ` (−${formatMoney(earlyFee)})` : ""}{bankFee ? ` (−${bankFeeText} de transferencia)` : ""}</p>
                <div className="mt-2"><RequestPayoutButton early secondary disabled={!canEarly} reason={earlyReason} label="Cobrar ahora" /></div>
              </div>
            </div>
            {hasFiscal && (
              <p className="mt-3 text-xs text-subtle">
                {revolut ? <>Cobras a tu cuenta de <strong className="text-foreground">Revolut</strong>: la transferencia es gratis.</> : <>Cobras a otro banco: se descuentan <strong className="text-foreground">{bankFeeText}</strong> de transferencia en cada cobro. Con una cuenta de Revolut es gratis.</>}
              </p>
            )}
            {openBlock && <div className="mt-4">{openBlock}</div>}
          </Panel>

          <Panel>
            <span id="datos" className="block scroll-mt-24" aria-hidden="true" />
            <SectionTitle icon="invoice">Tus datos de cobro</SectionTitle>
            {!hasFiscal && <p className="mb-4 text-sm text-subtle">Los necesitamos para pagarte: van en tu factura y en la transferencia.</p>}
            <FiscalForm initial={fiscal} bankFeeText={bankFeeText} hasPassword={access.hasPassword} openPayout={!!openPayout && !ibanFixable(openPayout)} ibanReturned={!!openPayout && ibanFixable(openPayout)} />
          </Panel>

          <Panel>
            <SectionTitle icon="videos">Movimientos</SectionTitle>
            {earnings.length ? (
              <ul className="divide-y divide-border text-sm">
                {earnings.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                    <div className="min-w-0 flex-1 basis-40">
                      <p className="font-medium">{e.kind === "adjustment" ? (e.amount_cents >= 0 ? "Añadido por Ritmya" : "Retirado por Ritmya") : earningKindLabel[e.kind]}{e.campaign_name ? ` · ${e.campaign_name}` : ""}</p>
                      <p className="text-xs text-subtle">{formatDateEs(e.created_at)}{e.sound ? ` · ${e.sound}` : ""}{e.description ? ` · ${e.description}` : ""}</p>
                    </div>
                    <span className={`text-xs ${e.status === "available" && !e.payout_id ? "text-ok" : e.status === "paid" || e.payout_id ? "text-subtle" : e.status === "cancelled" ? "text-danger" : "text-warn"}`}>{earningStatusText(e)}</span>
                    <span className={`shrink-0 whitespace-nowrap text-right font-semibold ${e.amount_cents < 0 ? "text-danger" : ""}`}>{formatMoney(e.amount_cents)}</span>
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
              <ul className="divide-y divide-border text-sm">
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
            <ul className="space-y-3 text-sm text-foreground/80">
              {/* Textos acordados el 17/11/2026; los importes salen de Parámetros y del Panel de creador. */}
              <li className="flex gap-3"><Icon name="check" size={16} className="mt-0.5 shrink-0 text-brand" /><span>Necesitas un mínimo de <strong className="text-foreground">{eurShort(panel.payout_min_eur)}</strong> de saldo para retirar.</span></li>
              <li className="flex gap-3"><Icon name="check" size={16} className="mt-0.5 shrink-0 text-brand" /><span>Después de los {waitDays} días de tu publicación, puedes hacer el retiro sin comisiones. Antes de los {waitDays} días con un <strong className="text-foreground">{feeText}%</strong> de comisión.</span></li>
              <li className="flex gap-3"><Icon name="check" size={16} className="mt-0.5 shrink-0 text-brand" /><span>Los retiros a cualquier cuenta bancaria que no sea de Revolut tendrán un cargo adicional de <strong className="text-foreground">{eurShort(com.bank_transfer_fee_eur)}</strong>.</span></li>
              <li className="flex gap-3"><Icon name="check" size={16} className="mt-0.5 shrink-0 text-brand" /><span>Puedes retirar tu dinero a través de una factura o transferencia bancaria convencional (PayPal estará disponible muy pronto).</span></li>
            </ul>
            {!noInvoice && <p className="mt-3 text-xs text-subtle">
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
    <div className="rounded-xl border border-border bg-foreground/[0.03] p-4 text-sm">
      <p className="mb-2 text-xs font-semibold">Datos para tu factura</p>
      {data.incomplete ? (
        <p className="text-subtle">Estamos completando nuestros datos fiscales. Escríbenos desde Ayuda y te los enviamos por email para que puedas emitir la factura.</p>
      ) : (
        <dl className="divide-y divide-border">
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
