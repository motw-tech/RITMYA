import { requireRole } from "@/lib/auth";
import { fetchAll } from "@/lib/paginate";
import { hasPermission } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";
import { todayMadrid } from "@/lib/creator/rules";
import { ACCOUNTING_FIELDS, accountingTotals, ENTITY_LABEL, monthLabel, parseAccounting } from "@/lib/accounting";
import { csvResponse, eurCell, toCsv, type Cell } from "@/lib/csv";

/**
 * Contabilidad en CSV para el gestor (reunión del 06/11/2026): resumen mes a mes con totales y, debajo, los apuntes
 * manuales del rango. Mismo permiso que la página («Pagar cobros» o «Mover dinero»); cada descarga queda registrada.
 */
export const dynamic = "force-dynamic";
const ymd = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: Request) {
  const s = await requireRole("admin");
  if (!hasPermission(s.profile, "money.pay") && !hasPermission(s.profile, "money.adjust")) return new Response("Sin permiso.", { status: 403 });
  const url = new URL(req.url);
  const today = todayMadrid();
  const desde = url.searchParams.get("desde");
  const hasta = url.searchParams.get("hasta");
  const from = desde && ymd.test(desde) ? desde : `${today.slice(0, 4)}-01-01`;
  const to = hasta && ymd.test(hasta) && hasta >= from ? hasta : today;
  const admin = createAdminClient();
  // Todos los apuntes del rango, por páginas (PostgREST corta a 1000 filas): auditoría 15/11/2026.
  const [summaryRes, entries] = await Promise.all([
    admin.rpc("admin_accounting_summary", { p_from: from, p_to: to }),
    fetchAll((a, b) => admin.from("accounting_entries").select("*").gte("entry_date", from).lte("entry_date", to).order("entry_date").order("id").range(a, b)).catch(() => null),
  ]);
  if (summaryRes.error || !entries) return new Response("No se ha podido leer la contabilidad.", { status: 500 });
  const summary = parseAccounting(summaryRes.data);
  const totals = accountingTotals(summary.months);
  const rows: Cell[][] = ACCOUNTING_FIELDS.map((f) => [f.label, ...summary.months.map((m) => eurCell(m[f.key])), eurCell(totals[f.key])]);
  rows.push([], ["Apuntes manuales"], ["Fecha", "Tipo", "Categoría", "Concepto", "Sociedad", "Importe (€)", "Nota", "Anulado"]);
  for (const e of entries) {
    rows.push([e.entry_date, e.kind === "income" ? "Ingreso" : "Gasto", e.category, e.concept, ENTITY_LABEL[e.entity] ?? e.entity, eurCell(e.kind === "expense" ? -Number(e.amount_cents) : Number(e.amount_cents)), e.note, e.voided_at ? `Sí: ${e.void_reason ?? ""}` : ""]);
  }
  await audit(s.userId, "accounting.exported", "accounting", `${from}_${to}`, { from, to });
  return csvResponse(`contabilidad-${from}-${to}.csv`, toCsv(["Concepto", ...summary.months.map((m) => monthLabel(m.month)), "Total"], rows));
}
