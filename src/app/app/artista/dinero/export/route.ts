import { requireRole } from "@/lib/auth";
import { getMyOrg } from "@/lib/orgs";
import { createAdminClient } from "@/lib/supabase/admin";
import { orgTxLabel } from "@/lib/economics";
import { earningKinds } from "@/lib/campaign-flow";
import { csvResponse, eurCell, toCsv } from "@/lib/csv";
import { formatDateTimeEs } from "@/lib/dates";

/** Movimientos de la organización activa en CSV para contabilidad (#247). */
export async function GET() {
  const s = await requireRole("artist");
  const bundle = await getMyOrg(s);
  if (!bundle) return new Response("Sin organización", { status: 404 });
  const admin = createAdminClient();
  const [{ data: campaigns }, rows] = await Promise.all([admin.from("campaigns").select("id, name").eq("org_id", bundle.org.id), allTransactions(bundle.org.id)]);
  const cname = (id: string | null) => (id ? campaigns?.find((c) => c.id === id)?.name ?? "" : "");
  const kinds = await earningKinds(rows.map((t) => t.earning_id));
  const body = toCsv(
    ["Fecha", "Tipo", "Campaña", "Motivo", "Importe (€)", "% de servicio"],
    rows.map((t) => [formatDateTimeEs(t.created_at), orgTxLabel(t, t.earning_id ? kinds.get(t.earning_id) : null), cname(t.campaign_id), t.reason, eurCell(t.amount_cents), t.service_pct]),
  );
  return csvResponse(`movimientos-${bundle.org.name}-${new Date().toISOString().slice(0, 10)}.csv`, body);
}

/** Todos los movimientos, por páginas de 1.000 (el máximo de filas por consulta de la API). */
async function allTransactions(orgId: string) {
  const admin = createAdminClient();
  const out: { created_at: string; kind: "deposit" | "fee" | "charge" | "refund" | "adjustment"; campaign_id: string | null; reason: string | null; amount_cents: number; service_pct: number | null; earning_id: string | null; reversal_of: string | null }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await admin.from("org_transactions").select("created_at, kind, campaign_id, reason, amount_cents, service_pct, earning_id, reversal_of").eq("org_id", orgId).order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, from + 999);
    out.push(...(data ?? []));
    if (!data || data.length < 1000 || from > 100_000) break;
  }
  return out;
}
