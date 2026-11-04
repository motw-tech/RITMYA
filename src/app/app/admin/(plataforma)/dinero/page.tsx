import Link from "next/link";
import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatMoney } from "@/lib/pricing";
import { reportError } from "@/lib/db";
import { earningKindLabel, earningStatusText, payoutBreakdown, payoutStatusLabel } from "@/lib/money";
import type { AdminMoneyTotals } from "@/lib/database.types";
import { AddEarningForm, PayoutActions, PrivateFileLink } from "./AdminMoneyForms";
import { Remesas } from "./Remesas";

export default async function AdminMoney({ searchParams }: { searchParams: Promise<{ todos?: string }> }) {
  await requireRole("admin");
  const { todos } = await searchParams;
  const admin = createAdminClient();
  const [{ data: payouts }, { data: earnings }, { data: creators }, { data: campaigns }, { data: totalsRaw, error: totalsError }] = await Promise.all([
    admin.from("payouts").select("*").order("requested_at", { ascending: false }).limit(200),
    admin.from("earnings").select("*").order("created_at", { ascending: false }).limit(todos ? 500 : 60),
    admin.from("creators").select("user_id, display_name").order("display_name").limit(5000),
    admin.from("campaigns").select("id, name").in("status", ["approved", "active", "paused", "finished"]).order("created_at", { ascending: false }).limit(300),
    admin.rpc("admin_money_totals"),
  ]);
  if (totalsError) reportError("admin_money_totals", totalsError);
  // Totales globales calculados en SQL: no dependen de cuántas filas se muestran abajo (#52, #77).
  const totals = (totalsRaw as unknown as AdminMoneyTotals | null) ?? { pending_cents: 0, available_cents: 0, reserved_cents: 0, paid_gross_cents: 0, paid_net_cents: 0, open_payouts: 0, open_payouts_net_cents: 0 };
  const name = (id: string) => creators?.find((c) => c.user_id === id)?.display_name || id.slice(0, 8);
  const tiles: [string, string, string?][] = [
    ["Cobros abiertos", String(totals.open_payouts), totals.open_payouts ? `${formatMoney(totals.open_payouts_net_cents)} netos a pagar` : undefined],
    ["Pendiente (retenido)", formatMoney(totals.pending_cents)],
    ["Disponible (sin pedir)", formatMoney(totals.available_cents), totals.reserved_cents ? `+ ${formatMoney(totals.reserved_cents)} reservado en cobros` : undefined],
    ["Pagado", formatMoney(totals.paid_net_cents), `neto transferido · ${formatMoney(totals.paid_gross_cents)} bruto`],
  ];

  return (
    <>
      <PageTitle title="Cobros y movimientos" intro="Los creadores piden el cobro desde su panel y suben la factura. Aquí la revisas y marcas el pago cuando hagas la transferencia." />
      <div className="mb-6 grid gap-4 sm:grid-cols-4">
        {tiles.map(([l, v, hint]) => (
          <div key={l} className="card py-4"><p className="text-xs uppercase tracking-wide text-muted">{l}</p><p className="mt-1 text-xl font-bold">{v}</p>{hint && <p className="mt-0.5 text-[11px] text-muted">{hint}</p>}</div>
        ))}
      </div>

      <Remesas />

      <Card title="Añadir o quitar dinero a un creador" className="mb-6">
        <p className="mb-3 text-xs text-muted">Bonus o corrección. Un bonus de campaña se carga a la organización o lo asume Viralizamos; los vídeos aprobados solo se crean al aprobar un vídeo real. En ajustes el motivo es obligatorio y el creador lo ve en sus movimientos. Para quitar dinero, pon el importe en negativo con tipo Ajuste.</p>
        <AddEarningForm creatorId="" creators={(creators ?? []).map((c) => ({ id: c.user_id, name: c.display_name || c.user_id.slice(0, 8) }))} campaigns={campaigns ?? []} />
      </Card>

      <Card title="Cobros solicitados">
        {payouts?.length ? (
          <div className="divide-y divide-border">
            {payouts.map((p) => {
              const b = payoutBreakdown(p);
              return (
                <div key={p.id} className="grid gap-3 py-3 md:grid-cols-[1fr_auto]">
                  <div className="text-sm">
                    <p className="font-semibold">
                      <Link href={`/app/admin/creadores/${p.creator_id}`} className="text-brand hover:underline">{name(p.creator_id)}</Link> · pagar {formatMoney(b.net_cents)}{b.fee_cents ? <span className="font-normal text-muted"> ({b.text}; {formatMoney(b.fee_cents)} para Viralizamos)</span> : null}
                      <span className={`badge ml-2 ${p.status === "paid" ? "bg-ok/15 text-ok" : p.status === "rejected" ? "bg-danger/15 text-danger" : "bg-warn/15 text-warn"}`}>{payoutStatusLabel[p.status]}</span>
                    </p>
                    <p className="text-xs text-muted">
                      Pedido el {new Date(p.requested_at).toLocaleString("es-ES")}
                      {p.paid_at ? ` · pagado el ${new Date(p.paid_at).toLocaleDateString("es-ES")}` : ""}
                      {p.payment_reference ? ` · ref. ${p.payment_reference}` : ""}
                      {p.invoice_number ? ` · factura nº ${p.invoice_number}` : ""}
                      {p.invoice_path ? <> · <PrivateFileLink path={p.invoice_path} label="Ver factura" /></> : " · sin factura todavía"}
                    </p>
                    {p.admin_note && <p className="mt-1 whitespace-pre-line text-xs text-muted">Notas: {p.admin_note}</p>}
                  </div>
                  <PayoutActions id={p.id} status={p.status} />
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-muted">Nadie ha pedido cobrar todavía.</p>
        )}
      </Card>

      <Card title="Últimos movimientos" className="mt-6">
        <p className="mb-3 text-xs text-muted">Los movimientos de vídeo se crean al aprobar vídeos de campaña; los bonus y ajustes, desde aquí o desde la ficha de cada creador. Las comisiones de referido se generan solas.</p>
        {earnings?.length ? (
          <table className="w-full text-xs">
            <thead className="text-left text-muted"><tr><th className="py-1">Fecha</th><th>Creador</th><th>Tipo</th><th>Campaña / sound</th><th>Estado</th><th className="text-right">Importe</th></tr></thead>
            <tbody className="divide-y divide-border">
              {earnings.map((e) => (
                <tr key={e.id}>
                  <td className="py-1.5">{new Date(e.created_at).toLocaleDateString("es-ES")}</td>
                  <td><Link href={`/app/admin/creadores/${e.creator_id}`} className="text-brand hover:underline">{name(e.creator_id)}</Link></td>
                  <td>{e.kind === "adjustment" ? (e.amount_cents >= 0 ? "Añadido por admin" : "Retirado por admin") : earningKindLabel[e.kind]}{e.kind === "referral" && e.source_creator_id ? ` (de ${name(e.source_creator_id)})` : ""}{e.cost_bearer === "org" ? " · cargado a la organización" : e.cost_bearer === "viralizamos" && e.kind === "bonus" ? " · coste Viralizamos" : ""}</td>
                  <td className="text-muted">{[e.campaign_name, e.sound].filter(Boolean).join(" · ") || e.description || "—"}</td>
                  <td>{earningStatusText(e)}</td>
                  <td className="text-right font-medium">{formatMoney(e.amount_cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-sm text-muted">Sin movimientos.</p>
        )}
        {!todos && (earnings?.length ?? 0) >= 60 && <Link href="/app/admin/dinero?todos=1" className="btn-ghost mt-3 text-xs">Ver más</Link>}
      </Card>
    </>
  );
}
