import { Banner, EmptyState, Notice, Panel, SectionTitle, Tile } from "@/components/app/creator/ui";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { getMyOrg } from "@/lib/orgs";
import { ORG_TX_LABEL } from "@/lib/economics";
import { formatEur } from "@/lib/pricing";
import { createClient } from "@/lib/supabase/server";
import { OrgFileLink } from "../campanas/[id]/Review";

export default async function ArtistMoney() {
  const s = await requireRole("artist");
  const bundle = await getMyOrg(s.userId);
  if (!bundle) {
    return (
      <>
        <Banner icon="money" title="Saldo y" highlight="facturas" />
        <Notice tone="warn" title="Tu cuenta no pertenece a ninguna organización">Escríbenos y te añadimos al equipo.</Notice>
      </>
    );
  }
  const supabase = await createClient();
  const [{ data: txs }, { data: invoices }, { data: campaigns }] = await Promise.all([
    supabase.from("org_transactions").select("*").eq("org_id", bundle.org.id).order("created_at", { ascending: false }),
    supabase.from("org_invoices").select("*").eq("org_id", bundle.org.id).order("issued_at", { ascending: false }),
    supabase.from("campaigns").select("id, name").eq("org_id", bundle.org.id),
  ]);
  const balance = (txs ?? []).reduce((a, t) => a + t.amount_cents, 0);
  const deposits = (txs ?? []).filter((t) => t.kind === "deposit").reduce((a, t) => a + t.amount_cents, 0);
  const charges = (txs ?? []).filter((t) => t.kind === "charge").reduce((a, t) => a + Math.abs(t.amount_cents), 0);
  const fees = (txs ?? []).filter((t) => t.kind === "fee").reduce((a, t) => a + Math.abs(t.amount_cents), 0);
  const servicePct = Number(bundle.org.service_pct ?? 20);
  const pendingInv = (invoices ?? []).filter((i) => i.status === "pending").reduce((a, i) => a + i.amount_cents, 0);
  const cname = (id: string | null) => campaigns?.find((c) => c.id === id)?.name;

  return (
    <>
      <Banner icon="money" title="Saldo y" highlight="facturas" subtitle={`Cada euro que entra y sale, con su motivo. Tu tarifa de servicio es el ${servicePct} % de cada ingreso; dentro de las campañas no hay ninguna comisión más.`} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile icon="money" label="Saldo para campañas" value={formatEur(balance)} hint="Lo que queda para pagar vídeos" tone="brand" />
        <Tile icon="check" label="Ingresado" value={formatEur(deposits)} hint={fees ? `Servicio Viralizamos ${servicePct} %: ${formatEur(fees)}` : "Pagos recibidos"} />
        <Tile icon="videos" label="Pagado a creadores" value={formatEur(charges)} hint="Vídeos aprobados, íntegro al creador" />
        <Tile icon="invoice" label="Facturas pendientes" value={formatEur(pendingInv)} hint={`${(invoices ?? []).filter((i) => i.status === "pending").length} por pagar`} tone={pendingInv ? "warn" : undefined} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <Panel>
          <SectionTitle icon="videos">Movimientos</SectionTitle>
          {txs?.length ? (
            <ul className="divide-y divide-white/10 text-sm">
              {txs.map((t) => (
                <li key={t.id} className="flex items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{t.kind === "adjustment" ? (t.amount_cents >= 0 ? "Añadido por Viralizamos" : "Retirado por Viralizamos") : ORG_TX_LABEL[t.kind]}{t.campaign_id ? ` · ${cname(t.campaign_id) ?? "campaña"}` : ""}</p>
                    <p className="text-xs text-white/50">{new Date(t.created_at).toLocaleString("es-ES")}{t.reason ? ` · ${t.reason}` : ""}</p>
                  </div>
                  <span className={`font-semibold ${t.amount_cents < 0 ? "text-danger" : "text-ok"}`}>{t.amount_cents > 0 ? "+" : ""}{formatEur(t.amount_cents)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon="money" title="Sin movimientos todavía" text={`Aquí verás cada ingreso (con el ${servicePct} % de servicio descontado como línea aparte), cada vídeo aprobado y cualquier ajuste, siempre con su motivo.`} />
          )}
        </Panel>
        <Panel>
          <SectionTitle icon="invoice">Facturas de Viralizamos</SectionTitle>
          {invoices?.length ? (
            <ul className="divide-y divide-white/10 text-sm">
              {invoices.map((i) => (
                <li key={i.id} className="flex items-center gap-3 py-2.5">
                  <Icon name="invoice" size={18} className="text-white/40" />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">Factura {i.number} · {formatEur(i.amount_cents)}</p>
                    <p className="text-xs text-white/50">{new Date(i.issued_at).toLocaleDateString("es-ES")}{i.concept ? ` · ${i.concept}` : ""}</p>
                  </div>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${i.status === "paid" ? "bg-ok/15 text-ok" : "bg-warn/15 text-warn"}`}>{i.status === "paid" ? "Pagada" : "Pendiente"}</span>
                  <span className="text-xs"><OrgFileLink path={i.file_path} label="Descargar" /></span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-white/50">Todavía no hay facturas.</p>
          )}
        </Panel>
      </div>
    </>
  );
}
