import Link from "next/link";
import { Card, PageTitle, StatStrip } from "@/components/app/ui";
import { FilterPills, Pagination, pageRange, redirectPastEnd } from "@/components/app/Pagination";
import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { APPROVAL_PERMISSION } from "@/lib/admin-rules";
import { fetchAll } from "@/lib/paginate";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatMoney } from "@/lib/pricing";
import { Remesas } from "./Remesas";
import { IncidenciasPago } from "./IncidenciasPago";
import { Conciliacion } from "./Conciliacion";
import { must, mustCount } from "@/lib/must";
import { creatorNames } from "@/lib/admin-data";
import { invoiceFree } from "@/lib/creator/validation";
import { isRevolutIban } from "@/lib/creator/fiscal";
import { formatIban } from "@/lib/invoices";
import { adminPayoutStatusText, waitingFor } from "@/lib/admin-labels";
import { payoutBreakdown } from "@/lib/money";
import { dualApprovalThresholdCents } from "@/lib/money-ops";
import { z } from "@/lib/validation";
import type { AdminMoneyTotals, PayoutStatus } from "@/lib/database.types";
import { AddEarningForm, ApprovalActions, CreatorInvoiceUpload, PayoutActions, PrivateFileLink } from "./AdminMoneyForms";
import { ExportCard } from "./ExportCard";
import { formatDateTimeEs } from "@/lib/dates";

const STATUS: [string, string][] = [
  ["abiertos", "Abiertos"],
  ["requested", "Falta factura"],
  ["invoice_received", "Por pagar"],
  ["paid", "Pagados"],
  ["rejected", "Rechazados"],
  ["todos", "Todos"],
];

const filters = z.object({
  estado: z.enum(["abiertos", "requested", "invoice_received", "paid", "rejected", "todos"]).catch("abiertos"),
  creador: z.string().uuid().optional().catch(undefined),
  pagina: z.string().optional(),
});

export default async function AdminMoney({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireRole("admin");
  // Cada botón según el permiso que exige su acción: sin él se ve, pero no se ofrece lo que luego fallaría.
  const canPay = hasPermission(s.profile, "money.pay");
  const canAdjust = hasPermission(s.profile, "money.adjust");
  const f = filters.parse(await searchParams);
  const { page, from, to, size } = pageRange(f.pagina);
  const admin = createAdminClient();
  let pq = admin.from("payouts").select("*", { count: "exact" }).order("requested_at", { ascending: false }).range(from, to);
  if (f.estado === "abiertos") pq = pq.in("status", ["requested", "invoice_received"]);
  else if (f.estado !== "todos") pq = pq.eq("status", f.estado as PayoutStatus);
  if (f.creador) pq = pq.eq("creator_id", f.creador);
  const [payoutsRes, campaigns, totalsRes, approvalsRes, threshold] = await Promise.all([
    pq,
    // Todas las campañas del selector (solo id y nombre), sin el corte silencioso en 300.
    canAdjust ? fetchAll((a, b) => admin.from("campaigns").select("id, name").in("status", ["approved", "active", "paused", "finished"]).order("created_at", { ascending: false }).order("id").range(a, b)) : Promise.resolve([] as { id: string; name: string }[]),
    admin.rpc("admin_money_totals"),
    admin.from("money_approvals").select("*", { count: "exact" }).eq("status", "pending").order("created_at").limit(50),
    dualApprovalThresholdCents(),
  ]);
  const params = { estado: f.estado, creador: f.creador };
  redirectPastEnd(payoutsRes, { page, size, base: "/app/admin/dinero", params });
  const { rows: payouts, count } = mustCount(payoutsRes, "cobros");
  // Totales globales calculados en SQL: no dependen de cuántas filas se muestran abajo (#52, #77).
  const totals = must(totalsRes, "totales") as unknown as AdminMoneyTotals;
  const { rows: approvals, count: approvalsCount } = mustCount(approvalsRes, "aprobaciones");
  const names = await creatorNames([...payouts.map((p) => p.creator_id), ...(f.creador ? [f.creador] : [])]);
  // Quién pagó cada cobro (AD9 de la auditoría de Joan): el nombre de la persona del equipo, con fecha y hora.
  const payerIds = [...new Set(payouts.map((p) => p.paid_by).filter((x): x is string => !!x))];
  const { data: payers } = payerIds.length ? await admin.from("profiles").select("id, full_name").in("id", payerIds) : { data: [] };
  const payerName = new Map((payers ?? []).map((x) => [x.id, x.full_name?.trim() || "alguien del equipo"]));
  // Particulares: no facturan. Hasta el 17/11/2026 cobraban por PayPal (los cobros de PayPal ya pedidos se pagan igual);
  // desde entonces, por transferencia a su IBAN como todos («sin factura»).
  const { data: payFiscal } = payouts.length ? await admin.from("creators").select("user_id, fiscal").in("user_id", [...new Set(payouts.map((p) => p.creator_id))]) : { data: [] };
  const fiscalOf = (c: { fiscal: unknown }) => (c.fiscal ?? null) as { paypal_email?: string; revolut_tag?: string; kind?: string; is_company?: boolean; vat_registered?: boolean } | null;
  const paypalOf = new Map((payFiscal ?? []).flatMap((c) => { const fz = fiscalOf(c); return fz?.paypal_email ? [[c.user_id, fz.paypal_email] as const] : []; }));
  const particular = new Set((payFiscal ?? []).filter((c) => invoiceFree(fiscalOf(c))).map((c) => c.user_id));
  // Remesas de los cobros de esta página: un cobro en una remesa enviada al banco no se toca desde aquí (#295).
  const batchIds = [...new Set(payouts.map((p) => p.batch_id).filter((x): x is string => !!x))];
  // Si la lectura falla, la página da error: sin la remesa se ofrecerían botones de pago sobre cobros remesados.
  const batchRows = batchIds.length ? must(await admin.from("payout_batches").select("id, reference, status").in("id", batchIds), "remesas de los cobros") : [];
  const batchOf = new Map((batchRows ?? []).map((b) => [b.id, b]));
  const tiles: [string, string, string?][] = [
    ["Cobros abiertos", String(totals.open_payouts), totals.open_payouts ? `${formatMoney(totals.open_payouts_net_cents)} netos a pagar` : undefined],
    ["Pendiente (retenido)", formatMoney(totals.pending_cents)],
    ["Disponible (sin pedir)", formatMoney(totals.available_cents), totals.reserved_cents ? `+ ${formatMoney(totals.reserved_cents)} reservado en cobros` : undefined],
    ["Pagado", formatMoney(totals.paid_net_cents), `neto transferido · ${formatMoney(totals.paid_gross_cents)} bruto`],
  ];

  return (
    <>
      <PageTitle
        title="Cobros"
        intro="Los creadores piden el cobro desde su panel y suben la factura. Aquí la revisas y marcas el pago cuando hagas la transferencia."
      />
      <StatStrip className="mb-6" items={tiles.map(([label, value, hint]) => ({ label, value, hint }))} />

      {/* Incidencias de la pasarela sin resolver (#309). */}
      <IncidenciasPago canResolve={canPay || canAdjust} />
      {/* Diferencias de la conciliación, con enlace a cada cobro, organización, campaña o creador. */}
      <Conciliacion canAdjust={canAdjust} />
      <Remesas canPay={canPay} />
      {(approvals.length > 0 || threshold != null) && (
        <Card title={`Aprobaciones de dinero pendientes (${approvalsCount})`} className="mb-6">
          <p className="mb-3 text-xs text-muted">{threshold != null ? `Los ajustes de más de ${formatMoney(threshold)} los tiene que aprobar otra persona del equipo. Pagar cobros no: queda registrado quién paga.` : "La doble aprobación está desactivada."} Se configura en Admins y permisos. Los importes de organizaciones van en neto para influencers (los ingresos, lo que pagó el artista); el total del artista es neto ÷ (1 − su %).</p>
          {approvals.length ? (
            <ul className="divide-y divide-border text-sm">
              {approvals.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="min-w-0 flex-1">{a.summary} <span className="text-xs text-muted">· {waitingFor(a.created_at)}</span></span>
                  {a.requested_by === s.userId || hasPermission(s.profile, APPROVAL_PERMISSION[a.kind]) ? <ApprovalActions id={a.id} mine={a.requested_by === s.userId} summary={a.summary} /> : <span className="text-xs text-muted">Solo puedes consultar</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Ninguna.</p>
          )}
          {approvalsCount > approvals.length && <p className="mt-2 text-xs text-muted">Se muestran las {approvals.length} más antiguas de {approvalsCount}.</p>}
        </Card>
      )}

      <Card title="Cobros" className="mb-6">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <FilterPills base="/app/admin/dinero" params={params} name="estado" value={f.estado} options={STATUS} label="Estado del cobro" />
          {f.creador && <Link href={`/app/admin/dinero?estado=${f.estado}`} className="badge bg-brand-soft text-brand">{names.get(f.creador) ?? "creador"} ✕<span className="sr-only"> (quitar filtro)</span></Link>}
        </div>
        {payouts.length ? (
          <div className="divide-y divide-border">
            {payouts.map((p) => {
              const b = payoutBreakdown(p);
              const who = names.get(p.creator_id) ?? p.creator_id.slice(0, 8);
              return (
                <div key={p.id} className="grid grid-cols-1 gap-3 py-3 md:grid-cols-[minmax(0,1fr)_auto]">
                  <div className="min-w-0 text-sm">
                    <p className="font-semibold">
                      <Link href={`/app/admin/creadores/${p.creator_id}`} className="hover:underline">{who}</Link> · pagar {formatMoney(b.net_cents)}{b.fee_cents ? <span className="font-normal text-muted"> ({b.text}; {formatMoney(b.fee_cents)} para Ritmya)</span> : null}
                      <span className={`badge ml-2 ${p.status === "paid" ? "bg-ok/15 text-ok" : p.status === "rejected" ? "bg-danger/15 text-danger" : "bg-warn/15 text-warn"}`}>{adminPayoutStatusText(p)}</span>
                    </p>
                    <p className="text-xs text-muted">
                      {p.method === "paypal" ? <><strong className="break-all text-foreground">PayPal {p.destination ?? paypalOf.get(p.creator_id) ?? "—"}</strong> (particular, sin factura) · </> : p.destination ? <>IBAN <strong className="select-all whitespace-nowrap font-mono text-foreground">{formatIban(p.destination)}</strong>{isRevolutIban(p.destination) ? (p.destination_revtag ? <> (Revolut <strong className="select-all text-foreground">@{p.destination_revtag}</strong>)</> : " (Revolut)") : ""}{particular.has(p.creator_id) ? " (particular, sin factura)" : ""} · </> : null}
                      Pedido el {formatDateTimeEs(p.requested_at)}
                      {p.status === "invoice_received" ? ` · factura recibida ${waitingFor(p.invoice_received_at ?? p.updated_at)}` : ""}
                      {p.paid_at ? ` · pagado el ${formatDateTimeEs(p.paid_at)}${p.paid_by ? ` por ${payerName.get(p.paid_by) ?? "alguien del equipo"}` : ""}` : ""}
                      {p.payment_reference ? ` · ref. ${p.payment_reference}` : ""}
                      {p.invoice_number ? ` · factura nº ${p.invoice_number}` : ""}
                      {p.invoice_path ? <> · <PrivateFileLink path={p.invoice_path} label="Ver factura" /></> : p.method === "paypal" || particular.has(p.creator_id) ? null : p.status === "requested" ? " · sin factura todavía" : " · sin archivo de factura"}
                      {" · "}<Link href={`/app/admin/actividad?tipo=payout&objeto=${p.id}`} className="hover:underline">historial</Link>
                    </p>
                    {p.admin_note && <p className="mt-1 whitespace-pre-line text-xs text-muted">Notas: {p.admin_note}</p>}
                  </div>
                  <PayoutActions
                    id={p.id}
                    status={p.status}
                    netLabel={formatMoney(b.net_cents)}
                    creatorName={who}
                    batch={p.batch_id && batchOf.get(p.batch_id)?.status === "generated" ? batchOf.get(p.batch_id)!.reference : null}
                    transfer={p.transfer_provider_ref}
                    canPay={canPay}
                    paypal={p.method === "paypal" ? (p.destination ?? paypalOf.get(p.creator_id) ?? "su cuenta de PayPal") : null}
                  />
                  {canPay && p.method !== "paypal" && (p.status === "requested" || p.status === "invoice_received") && !p.batch_id && !p.transfer_provider_ref && (
                    <CreatorInvoiceUpload payoutId={p.id} replacing={!!p.invoice_path} />
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-muted">{f.estado === "abiertos" ? "No hay cobros abiertos." : "No hay cobros en este estado."}</p>
        )}
        <Pagination base="/app/admin/dinero" params={params} page={page} size={size} total={count} shown={payouts.length} label="cobros" />
      </Card>
      <details className="card mb-6 [&[open]>summary]:mb-3">
        <summary className="cursor-pointer text-sm font-semibold">Añadir o quitar dinero a un creador</summary>
        <p className="mb-3 text-xs text-muted">Premio o corrección. Un premio ligado a una campaña se carga a la organización o lo asume Ritmya; los vídeos aprobados solo se crean al aprobar un vídeo real. En ajustes el motivo es obligatorio y el creador lo ve en sus movimientos. Para quitar dinero, pon el importe en negativo con tipo Ajuste.</p>
        {canAdjust ? <AddEarningForm campaigns={campaigns} /> : <p className="text-sm text-muted">Solo puedes consultar: no tienes el permiso «Mover dinero».</p>}
      </details>

      {canPay || canAdjust ? <ExportCard /> : null}
    </>
  );
}
