import Link from "next/link";
import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatEur } from "@/lib/pricing";
import { earningKindLabel, earningStatusLabel, payoutStatusLabel } from "@/lib/money";
import { AddEarningForm, PayoutActions, PrivateFileLink } from "./AdminMoneyForms";

export default async function AdminMoney({ searchParams }: { searchParams: Promise<{ todos?: string }> }) {
  await requireRole("admin");
  const { todos } = await searchParams;
  const admin = createAdminClient();
  const [{ data: payouts }, { data: earnings }, { data: creators }] = await Promise.all([
    admin.from("payouts").select("*").order("requested_at", { ascending: false }).limit(200),
    admin.from("earnings").select("*").order("created_at", { ascending: false }).limit(todos ? 500 : 60),
    admin.from("creators").select("user_id, display_name"),
  ]);
  const name = (id: string) => creators?.find((c) => c.user_id === id)?.display_name || id.slice(0, 8);
  const open = (payouts ?? []).filter((p) => p.status === "requested" || p.status === "invoice_received");
  const totals = {
    pending: (earnings ?? []).filter((e) => e.status === "pending").reduce((a, e) => a + e.amount_cents, 0),
    available: (earnings ?? []).filter((e) => e.status === "available").reduce((a, e) => a + e.amount_cents, 0),
    paid: (earnings ?? []).filter((e) => e.status === "paid").reduce((a, e) => a + e.amount_cents, 0),
  };

  return (
    <>
      <PageTitle title="Cobros y movimientos" intro="Los creadores piden el cobro desde su panel y suben la factura. Aquí la revisas y marcas el pago cuando hagas la transferencia." />
      <div className="mb-6 grid gap-4 sm:grid-cols-4">
        {[["Cobros abiertos", String(open.length)], ["Pendiente (retenido)", formatEur(totals.pending)], ["Disponible para los creadores", formatEur(totals.available)], ["Pagado", formatEur(totals.paid)]].map(([l, v]) => (
          <div key={l} className="card py-4"><p className="text-xs uppercase tracking-wide text-muted">{l}</p><p className="mt-1 text-xl font-bold">{v}</p></div>
        ))}
      </div>

      <Card title="Añadir o quitar dinero a un creador" className="mb-6">
        <p className="mb-3 text-xs text-muted">Pago extra, compensación o corrección. El motivo es obligatorio y el creador lo ve en sus movimientos como «Añadido / Retirado por Viralizamos». Para quitar dinero, pon el importe en negativo con tipo Ajuste.</p>
        <AddEarningForm creatorId="" creators={(creators ?? []).map((c) => ({ id: c.user_id, name: c.display_name || c.user_id.slice(0, 8) }))} />
      </Card>

      <Card title="Cobros solicitados">
        {payouts?.length ? (
          <div className="divide-y divide-border">
            {payouts.map((p) => (
              <div key={p.id} className="grid gap-3 py-3 md:grid-cols-[1fr_auto]">
                <div className="text-sm">
                  <p className="font-semibold">
                    <Link href={`/app/admin/creadores/${p.creator_id}`} className="text-brand hover:underline">{name(p.creator_id)}</Link> · pagar {formatEur(p.net_cents ?? p.amount_cents)}{p.fee_cents ? <span className="font-normal text-muted"> ({formatEur(p.amount_cents)} − {Number(p.fee_pct)} % gestión = {formatEur(p.fee_cents)} para Viralizamos)</span> : null}
                    <span className={`badge ml-2 ${p.status === "paid" ? "bg-ok/15 text-ok" : p.status === "rejected" ? "bg-danger/15 text-danger" : "bg-warn/15 text-warn"}`}>{payoutStatusLabel[p.status]}</span>
                  </p>
                  <p className="text-xs text-muted">
                    Pedido el {new Date(p.requested_at).toLocaleString("es-ES")}
                    {p.paid_at ? ` · pagado el ${new Date(p.paid_at).toLocaleDateString("es-ES")}` : ""}
                    {p.invoice_number ? ` · factura nº ${p.invoice_number}` : ""}
                    {p.invoice_path ? <> · <PrivateFileLink path={p.invoice_path} label="Ver factura" /></> : " · sin factura todavía"}
                    {p.admin_note ? ` · nota: ${p.admin_note}` : ""}
                  </p>
                </div>
                <PayoutActions id={p.id} status={p.status} />
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted">Nadie ha pedido cobrar todavía.</p>
        )}
      </Card>

      <Card title="Últimos movimientos" className="mt-6">
        <p className="mb-3 text-xs text-muted">Los movimientos se añaden desde la ficha de cada creador (vídeo aprobado, bonus, ajuste). Las comisiones de referido se generan solas.</p>
        {earnings?.length ? (
          <table className="w-full text-xs">
            <thead className="text-left text-muted"><tr><th className="py-1">Fecha</th><th>Creador</th><th>Tipo</th><th>Campaña / sound</th><th>Estado</th><th className="text-right">Importe</th></tr></thead>
            <tbody className="divide-y divide-border">
              {earnings.map((e) => (
                <tr key={e.id}>
                  <td className="py-1.5">{new Date(e.created_at).toLocaleDateString("es-ES")}</td>
                  <td><Link href={`/app/admin/creadores/${e.creator_id}`} className="text-brand hover:underline">{name(e.creator_id)}</Link></td>
                  <td>{e.kind === "adjustment" ? (e.amount_cents >= 0 ? "Añadido por admin" : "Retirado por admin") : earningKindLabel[e.kind]}{e.kind === "referral" && e.source_creator_id ? ` (de ${name(e.source_creator_id)})` : ""}</td>
                  <td className="text-muted">{[e.campaign_name, e.sound].filter(Boolean).join(" · ") || e.description || "—"}</td>
                  <td>{earningStatusLabel[e.status]}</td>
                  <td className="text-right font-medium">{formatEur(e.amount_cents)}</td>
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
