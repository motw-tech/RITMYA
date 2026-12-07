import { requireRole } from "@/lib/auth";
import { getMyOrg } from "@/lib/orgs";
import { createAdminClient } from "@/lib/supabase/admin";
import { orgBalanceShown, orgTxLabel, orgTxShownCents } from "@/lib/economics";
import { campaignServicePcts } from "@/lib/campaign-service";
import { earningKinds } from "@/lib/campaign-flow";
import { csvResponse, eurCell, toCsv } from "@/lib/csv";
import { formatDateTimeEs } from "@/lib/dates";
import { fetchAll } from "@/lib/paginate";

/** Movimientos de la organización activa en CSV para contabilidad (#247). */
export async function GET(req: Request) {
  const s = await requireRole("artist");
  const org = new URL(req.url).searchParams.get("org");
  const bundle = await getMyOrg(s, { orgId: org && /^[0-9a-f-]{36}$/i.test(org) ? org : undefined });
  if (!bundle) return new Response("Sin organización", { status: 404 });
  const admin = createAdminClient();
  // Todo, por páginas con orden total; si una página falla, la descarga falla (no sale un CSV a medias).
  const [campaigns, rows] = await Promise.all([fetchAll((from, to) => admin.from("campaigns").select("id, name").eq("org_id", bundle.org.id).order("id").range(from, to)), allTransactions(bundle.org.id)]);
  const campaignName = new Map(campaigns.map((c) => [c.id, c.name]));
  const cname = (id: string | null) => (id ? campaignName.get(id) ?? "" : "");
  const kinds = await earningKinds(rows.map((t) => t.earning_id));
  // Como en Saldo y facturas (reunión del 06/11/2026): ingresos por lo pagado, sin los movimientos del servicio de
  // Ritmya (ni sus anulaciones) y el resto en bruto: los de una campaña con el % de la campaña, el resto con el % con que
  // se ingresó el saldo (AD10), no con el que tenga hoy la organización.
  const kindById = new Map(rows.map((t) => [t.id, t.kind]));
  const pcts = await campaignServicePcts(campaigns, () => bundle.org.service_pct);
  const { paidInPct } = orgBalanceShown(rows, (id) => pcts.get(id), bundle.org.service_pct);
  const shown = rows.flatMap((t) => {
    const cents = orgTxShownCents(t, t.reversal_of ? kindById.get(t.reversal_of) : null, (t.campaign_id ? pcts.get(t.campaign_id) : null) ?? paidInPct);
    return cents == null ? [] : [{ ...t, cents }];
  });
  const body = toCsv(
    ["Fecha", "Tipo", "Campaña", "Motivo", "Importe (€)"],
    shown.map((t) => [formatDateTimeEs(t.created_at), orgTxLabel(t, t.earning_id ? kinds.get(t.earning_id) : null), cname(t.campaign_id), t.reason, eurCell(t.cents)]),
  );
  return csvResponse(`movimientos-${bundle.org.name}-${new Date().toISOString().slice(0, 10)}.csv`, body);
}

/** Todos los movimientos, por páginas de 1.000 (el máximo de filas por consulta de la API), sin tope y lanzando si falla. */
async function allTransactions(orgId: string) {
  const admin = createAdminClient();
  return fetchAll((from, to) => admin.from("org_transactions").select("id, created_at, kind, campaign_id, reason, amount_cents, earning_id, reversal_of").eq("org_id", orgId).order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, to));
}
