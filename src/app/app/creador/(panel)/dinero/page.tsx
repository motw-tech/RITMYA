import Link from "next/link";
import { Icon } from "@/components/app/icons";
import { Notice, PageTitle } from "@/components/app/creator/ui";
import { getAccountAuth, requireRole } from "@/lib/auth";
import { getMyCreator } from "@/lib/creators";
import { earningKindLabel, earningStatusText, getMyEarnings, payoutBreakdown, payoutStatusText } from "@/lib/money";
import { fillPanelText, PAYOUT_WHEN } from "@/lib/panel-content";
import { formatMoney } from "@/lib/pricing";
import { invoiceData } from "@/lib/creator/invoice";
import { ibanFixable, maskIban } from "@/lib/creator/fiscal";
import { getPayoutState, startPayoutQuote } from "@/lib/creator/payout-state";
import type { FiscalInput } from "@/lib/creator/validation";
import { FiscalForm, InvoiceUpload } from "./MoneyForms";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { formatDateEs } from "@/lib/dates";
import { formatPct } from "@/lib/format";
import { isAppRequest } from "@/lib/in-app";
import { AppPayoutRules, AppPayoutWhere, AppWallet } from "./AppWallet";

export const metadata = { title: "Mi cartera" };


export default async function CreatorMoney() {
  const s = await requireRole("creator");
  // Lo que se puede cobrar se pide a la vez que los movimientos (antes iba detrás: un viaje más a la base de datos).
  const quoteP = startPayoutQuote(s.userId);
  quoteP.catch(() => undefined);
  const [bundle, { earnings, payouts, summary }, access, flow, inApp] = await Promise.all([getMyCreator(s.userId), getMyEarnings(s.userId), getAccountAuth(s), getCampaignFlow(), isAppRequest()]);
  // Reglas del cobro (sin comisión a los N días, anticipado, IBAN, Revolut…): las mismas que la hoja de saldo de la app.
  const state = await getPayoutState(s.userId, bundle?.creator.fiscal, payouts, quoteP);
  const { panel, com, waitDays, feePct, fiscal, hasFiscal, bankFeeCents, noInvoice, openPayout } = state;
  const bankFeeText = formatMoney(bankFeeCents);
  // Particulares: sin factura (07/11/2026). Los cobros que se pidieron por PayPal antes del 17/11 se pagan por PayPal.
  const paypal = openPayout?.method === "paypal";
  // {payout_days} vale lo mismo que en Ayuda: el cobro se pide cuando se quiera; lo que cuenta es el plazo de pago desde la factura (#235).
  const fill = (t: string) => fillPanelText(t, { fee_pct: feePct, payout_wait: waitDays, payout_min: panel.payout_min_eur, payout_days: PAYOUT_WHEN, bonus_day: flow.bonus_day, early_min: com.early_payout_min_eur, bank_fee: com.bank_transfer_fee_eur });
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

  // Mi cartera, en la web y en la app (especificación de RITMYA; web desde el 26/11/2026): total y desglose, los dos
  // cobros, dónde cobra, datos de cobro, movimientos, facturas y cobros, y cómo funciona. En la web, en dos columnas:
  // a la derecha dónde cobra y cómo funciona.
  return (
    <>
    <PageTitle title="Mi cartera" />
    <div className="flex flex-col gap-6 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,320px)] md:items-start md:gap-5">
      <div className="contents md:block md:space-y-5">
        <AppWallet summary={summary} state={state} bonusDay={flow.bonus_day} openPayoutBlock={openBlock ? <div className="vz-app-card p-4 text-foreground">{openBlock}</div> : null} />
        {/* Movimientos y Facturas y cobros: filas plegables con la lista completa dentro (especificación, Mi cartera). */}
        <ul className="vz-app-list order-3 md:order-none" aria-label="Movimientos y cobros">
          <li>
            <details className="group">
              <summary className="vz-app-row">
                <span className="flex-1">Movimientos</span>
                <span className="text-sm font-medium text-muted">{earnings.length ? (earnings.length >= 500 ? "Los 500 últimos" /* getMyEarnings lee 500 */ : earnings.length) : "Aún no hay"}</span>
                <Icon name="chevron" size={16} className="vz-acc-icon shrink-0 text-muted transition" />
              </summary>
              <div className="border-t border-border px-4 pb-2 pt-1 md:px-5">
                {earnings.length ? (
                  <ul className="divide-y divide-border text-sm">
                    {(inApp ? earnings.slice(0, 30) : earnings).map((e) => (
                      <li key={e.id} className="flex items-center gap-3 py-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold">{e.kind === "adjustment" ? (e.amount_cents >= 0 ? "Añadido por Ritmya" : "Retirado por Ritmya") : earningKindLabel[e.kind]}{e.campaign_name ? ` · ${e.campaign_name}` : ""}</p>
                          <p className="text-xs text-muted">{formatDateEs(e.created_at)} · {earningStatusText(e)}{e.sound ? ` · ${e.sound}` : ""}{e.description ? ` · ${e.description}` : ""}</p>
                          {/* La comisión de gestión, desglosada (auditoría 05/12/2026): lo cobrado ya va sin ella. */}
                          {e.fee && <p className="text-xs text-muted">Precio {formatMoney(e.fee.price_cents)} − comisión de gestión {formatPct(e.fee.pct)} ({formatMoney(e.fee.fee_cents)})</p>}
                        </div>
                        <span className={`shrink-0 whitespace-nowrap font-bold tabular-nums ${e.amount_cents < 0 ? "text-danger" : ""}`}>{formatMoney(e.amount_cents)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="py-2">
                    <p className="text-sm text-muted">Aquí aparecerá cada vídeo aprobado, cada premio y lo que generen tus referidos.</p>
                    <Link href="/app/creador/campanas" className="vz-app-btn-ghost vz-app-btn-sm mt-3">Ver campañas</Link>
                  </div>
                )}
              </div>
            </details>
          </li>
          <li>
            <details className="group">
              <summary className="vz-app-row">
                <span className="flex-1">Facturas y cobros</span>
                <span className="text-sm font-medium text-muted">{payouts.length ? payouts.length : "Aún no hay"}</span>
                <Icon name="chevron" size={16} className="vz-acc-icon shrink-0 text-muted transition" />
              </summary>
              <div className="border-t border-border px-4 pb-2 pt-1 md:px-5">
                {payouts.length ? (
                  <ul className="divide-y divide-border text-sm">
                    {payouts.map((p) => (
                      <li key={p.id} className="flex items-center gap-3 py-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold tabular-nums">{formatMoney(payoutBreakdown(p).net_cents)}{p.fee_cents ? <span className="ml-1 text-xs font-normal text-muted">({payoutBreakdown(p).text})</span> : null}</p>
                          <p className="text-xs text-muted">Pedido el {formatDateEs(p.requested_at)}{p.paid_at ? ` · pagado el ${formatDateEs(p.paid_at)}` : ""}{p.admin_note ? ` · ${p.admin_note}` : ""}</p>
                        </div>
                        <span className={`vz-app-tag ${p.status === "paid" ? "vz-app-tag-ok" : p.status === "rejected" ? "vz-app-tag-danger" : "vz-app-tag-review"}`}>{payoutStatusText(p)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted">Aún no has cobrado nada.</p>
                )}
              </div>
            </details>
          </li>
        </ul>
        <section className="vz-app-card order-2 px-4 py-4 md:order-none md:px-5" aria-labelledby="datos-titulo">
          <span id="datos" className="block scroll-mt-24" aria-hidden="true" />
          <h2 id="datos-titulo" className="mb-3 text-lg font-extrabold">Datos de cobro</h2>
          {!hasFiscal && <p className="mb-4 text-sm text-muted">Los necesitamos para pagarte: van en tu factura y en la transferencia.</p>}
          <FiscalForm initial={fiscal} bankFeeText={bankFeeText} hasPassword={access.hasPassword} openPayout={!!openPayout && !ibanFixable(openPayout)} ibanReturned={!!openPayout && ibanFixable(openPayout)} />
        </section>
      </div>
      <div className="contents md:block md:space-y-5">
        <div className="order-1 md:order-none"><AppPayoutWhere state={state} /></div>
        <div className="order-5 md:order-none"><AppPayoutRules state={state} /></div>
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
        <>
          <Link href={`/app/creador/factura/${payoutId}`} target="_blank" className="vz-web-only btn-secondary mt-3 text-xs">Abrir la plantilla de factura</Link>
          {/* En la app no se puede imprimir ni guardar en PDF (antes el enlace llevaba a Safari sin sesión). */}
          <p className="vz-app-only mt-3 text-xs text-subtle">La plantilla de factura para imprimir o guardar en PDF está en Mi cartera, en ritmya.com desde el ordenador.</p>
        </>
      )}
    </div>
  );
}
