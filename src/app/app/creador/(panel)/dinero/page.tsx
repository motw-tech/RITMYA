import Link from "next/link";
import { Banner, EmptyState, Notice, Panel, SectionTitle, StepCards, Tile } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getCommissions, getPanelContent } from "@/lib/config";
import { withdrawFee } from "@/lib/economics";
import { getMyCreator } from "@/lib/creators";
import { earningKindLabel, earningStatusText, getMyEarnings, payoutBreakdown, payoutStatusLabel } from "@/lib/money";
import { fillPanelText } from "@/lib/panel-content";
import { formatMoney } from "@/lib/pricing";
import { FiscalForm, InvoiceUpload, RequestPayoutButton } from "./MoneyForms";
import type { FiscalInput } from "../actions";

export default async function CreatorMoney() {
  const s = await requireRole("creator");
  const [bundle, panel, com, { earnings, payouts, summary }] = await Promise.all([getMyCreator(s.userId), getPanelContent(), getCommissions(), getMyEarnings(s.userId)]);
  const feePct = com.creator_withdraw_pct;
  const quote = withdrawFee(summary.available_cents, feePct);
  const fiscal = (bundle?.creator.fiscal ?? null) as Partial<FiscalInput> | null;
  const hasFiscal = !!fiscal?.tax_id;
  const openPayout = payouts.find((p) => p.status === "requested" || p.status === "invoice_received");
  const minCents = panel.payout_min_eur * 100;
  const canRequest = hasFiscal && !openPayout && summary.available_cents >= minCents;
  const fill = (t: string) => fillPanelText(t, { fee_pct: feePct, payout_min: panel.payout_min_eur, payout_days: panel.payout_days });
  const reason = !hasFiscal ? "Rellena tus datos de cobro primero." : openPayout ? "Ya tienes un cobro en curso." : summary.available_cents < minCents ? `Mínimo ${panel.payout_min_eur} € disponibles.` : undefined;

  return (
    <>
      <Banner icon="money" title="Mi" highlight="dinero" subtitle={`Cobras un precio fijo por cada vídeo aprobado y bonus si superas el objetivo. Pedimos cobros ${panel.payout_days}.`} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile icon="sparkles" label="Lo que has generado" value={formatMoney(summary.generated_cents)} hint="Desde que empezaste" tone="brand" />
        <Tile icon="check" label="Disponible para cobrar" value={formatMoney(summary.available_cents)} hint={summary.available_cents ? `Recibirás ${formatMoney(quote.net_cents)} tras el ${feePct} % de gestión` : `Mínimo ${panel.payout_min_eur} € por cobro`} tone="ok" />
        <Tile
          icon="clock"
          label="Pendiente"
          value={formatMoney(summary.pending_cents + summary.awaiting_publication_cents)}
          hint={
            [
              summary.pending_bonus_cents ? `${formatMoney(summary.pending_bonus_cents)} de bonus a 30 días` : "",
              summary.awaiting_publication_cents ? `${formatMoney(summary.awaiting_publication_cents)} al verificar tu publicación` : "",
              summary.in_review_cents ? `${formatMoney(summary.in_review_cents)} en borradores en revisión` : "",
              summary.bonus_possible_cents ? `hasta ${formatMoney(summary.bonus_possible_cents)} de bonus en juego` : "",
              summary.reserved_cents ? `+ ${formatMoney(summary.reserved_cents)} reservado en tu cobro` : "",
            ].filter(Boolean).join(" · ") || "Bonus a 30 días y retenidos"
          }
        />
        <Tile icon="invoice" label="Ya pagado (neto)" value={formatMoney(summary.paid_cents)} hint={summary.requested_cents ? `${formatMoney(summary.requested_cents)} netos en proceso` : "Transferido a tu cuenta"} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.15fr_1fr]">
        <div className="space-y-6">
          <Panel>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <SectionTitle icon="money">Pedir un cobro</SectionTitle>
                <p className="text-sm text-white/60">{fill(panel.payout_note)}</p>
              </div>
              <RequestPayoutButton disabled={!canRequest} reason={reason} />
            </div>
            <div className="mt-4 grid gap-2 rounded-xl border border-white/10 bg-white/[.03] px-4 py-3 text-sm sm:grid-cols-3">
              <div><p className="text-[11px] uppercase tracking-wide text-white/45">Disponible</p><p className="font-semibold">{formatMoney(summary.available_cents)}</p></div>
              <div><p className="text-[11px] uppercase tracking-wide text-white/45">Gestión de cobro ({feePct} %)</p><p className="font-semibold text-white/70">−{formatMoney(quote.fee_cents)}</p></div>
              <div><p className="text-[11px] uppercase tracking-wide text-white/45">Recibes</p><p className="font-display text-lg font-extrabold text-ok">{formatMoney(quote.net_cents)}</p></div>
              <p className="text-xs text-white/45 sm:col-span-3">El {feePct} % cubre la gestión del cobro, la factura y la transferencia. Es lo único que se descuenta: dentro de las campañas cobras exactamente el precio que acordaste.</p>
            </div>
            {openPayout && (
              <div className="mt-4">
                <Notice tone={openPayout.status === "requested" ? "warn" : "ok"} title={`Cobro de ${formatMoney(openPayout.net_cents ?? openPayout.amount_cents)} · ${payoutStatusLabel[openPayout.status]}`}>
                  {openPayout.status === "requested" ? fill(panel.invoice_note) : "Tenemos tu factura. Te avisamos por email cuando hagamos la transferencia."}
                </Notice>
                {openPayout.status === "requested" && <InvoiceUpload payoutId={openPayout.id} userId={s.userId} />}
                {openPayout.status === "invoice_received" && openPayout.invoice_number && <p className="mt-2 text-xs text-white/50">Factura nº {openPayout.invoice_number}</p>}
              </div>
            )}
          </Panel>

          <Panel>
            <SectionTitle icon="invoice">Tus datos de cobro</SectionTitle>
            {!hasFiscal && <p className="mb-4 text-sm text-white/60">Los necesitamos para pagarte: van en tu factura y en la transferencia.</p>}
            <FiscalForm initial={fiscal} />
          </Panel>

          <Panel>
            <SectionTitle icon="videos">Movimientos</SectionTitle>
            {earnings.length ? (
              <ul className="divide-y divide-white/10 text-sm">
                {earnings.map((e) => (
                  <li key={e.id} className="flex items-center gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{e.kind === "adjustment" ? (e.amount_cents >= 0 ? "Añadido por Viralizamos" : "Retirado por Viralizamos") : earningKindLabel[e.kind]}{e.campaign_name ? ` · ${e.campaign_name}` : ""}</p>
                      <p className="text-xs text-white/50">{new Date(e.created_at).toLocaleDateString("es-ES")}{e.sound ? ` · ${e.sound}` : ""}{e.description ? ` · ${e.description}` : ""}</p>
                    </div>
                    <span className={`text-xs ${e.status === "available" && !e.payout_id ? "text-ok" : e.status === "paid" || e.payout_id ? "text-white/50" : e.status === "cancelled" ? "text-danger" : "text-warn"}`}>{earningStatusText(e)}</span>
                    <span className={`w-20 text-right font-semibold ${e.amount_cents < 0 ? "text-danger" : ""}`}>{formatMoney(e.amount_cents)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon="money" title="Aún no hay movimientos" text="Aquí aparecerá cada vídeo aprobado, cada bonus y lo que generen tus referidos." action={<Link href="/app/creador/campanas" className="btn-secondary text-xs">Ver campañas</Link>} />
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
                      <p className="font-medium">{formatMoney(payoutBreakdown(p).net_cents)}{p.fee_cents ? <span className="ml-1 text-xs font-normal text-white/45">({payoutBreakdown(p).text})</span> : null}</p>
                      <p className="text-xs text-white/50">Pedido el {new Date(p.requested_at).toLocaleDateString("es-ES")}{p.paid_at ? ` · pagado el ${new Date(p.paid_at).toLocaleDateString("es-ES")}` : ""}{p.admin_note ? ` · ${p.admin_note}` : ""}</p>
                    </div>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${p.status === "paid" ? "bg-ok/15 text-ok" : p.status === "rejected" ? "bg-danger/15 text-danger" : "bg-warn/15 text-warn"}`}>{payoutStatusLabel[p.status]}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-white/50">Aún no has cobrado nada. Tu primer cobro llegará cuando tengas {panel.payout_min_eur} € disponibles.</p>
            )}
          </Panel>

          <Panel>
            <SectionTitle icon="help">Cómo funciona el cobro</SectionTitle>
            <StepCards
              cols={2}
              steps={[
                { n: "1", title: "Vídeo aprobado", text: "Su precio fijo pasa a tu saldo disponible. El bonus, a los 30 días." },
                { n: "2", title: "Pide el cobro", text: `Cuando tengas ${panel.payout_min_eur} € o más, ${panel.payout_days}. Se descuenta el ${feePct} % de gestión.` },
                { n: "3", title: "Sube tu factura", text: "Por el importe que recibes, a nombre de Viralizamos. Te damos los datos." },
                { n: "4", title: "Transferencia", text: "En un máximo de 15 días desde tu factura.", tone: "ok" },
              ]}
            />
            <p className="mt-3 text-xs text-white/50">
              ¿Dudas con la factura? En <Link href="/app/creador/ayuda" className="text-brand hover:underline">Ayuda</Link> tienes los datos que debe llevar.
            </p>
          </Panel>
        </div>
      </div>
    </>
  );
}
