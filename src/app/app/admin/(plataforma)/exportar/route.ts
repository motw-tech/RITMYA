import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";
import { adminEarningKindLabel, adminPayoutStatusText } from "@/lib/admin-labels";
import { ORG_TX_LABEL, orgTxLabel } from "@/lib/economics";
import { earningKinds } from "@/lib/campaign-flow";
import { earningStatusText } from "@/lib/money";
import { formatDateEs, madridDayEndIso, madridDayStartIso, madridYmd } from "@/lib/dates";
import { z } from "@/lib/validation";
import type { Earning, OrgTxKind } from "@/lib/database.types";
import { fetchAll, inChunks } from "@/lib/paginate";

/**
 * Exportación contable en CSV (#182): cobros, movimientos de creadores, movimientos de organizaciones y facturas,
 * por rango de fechas, con los totales por concepto al final. Solo admins con permiso de dinero («Pagar cobros» o
 * «Mover dinero»): lleva datos fiscales y personales. Cada descarga queda registrada.
 * Formato pensado para Excel en español: separador «;», importes con coma decimal y BOM UTF-8.
 */
export const dynamic = "force-dynamic";

const params = z.object({
  tipo: z.enum(["cobros", "movimientos", "organizaciones", "facturas"]),
  desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

type Cell = string | number | null | undefined;
const eur = (cents: number | null | undefined) => (cents == null ? "" : (cents / 100).toFixed(2).replace(".", ","));
const date = (iso: string | null | undefined) => (iso ? formatDateEs(iso) : "");
function csvCell(v: Cell): string {
  const s = v == null ? "" : String(v);
  // Evita que Excel interprete fórmulas (=, +, -, @) en textos escritos por usuarios.
  const safe = /^[=+@\t\r]/.test(s) || (/^-/.test(s) && !/^-?\d+(,\d+)?$/.test(s)) ? `'${s}` : s;
  return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
const toCsv = (rows: Cell[][]) => "﻿" + rows.map((r) => r.map(csvCell).join(";")).join("\r\n") + "\r\n";

export async function GET(req: Request) {
  const s = await requireRole("admin");
  if (!hasPermission(s.profile, "money.pay") && !hasPermission(s.profile, "money.adjust"))
    return new Response("Para descargar la exportación contable necesitas el permiso «Pagar cobros» o «Mover dinero».", { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const url = new URL(req.url);
  const p = params.safeParse(Object.fromEntries(url.searchParams));
  if (!p.success) return new Response("Parámetros no válidos: tipo, desde y hasta (AAAA-MM-DD).", { status: 400 });
  const { tipo, desde, hasta } = p.data;
  if (desde > hasta) return new Response("La fecha «desde» es posterior a «hasta»: vuelve atrás y cambia el rango.", { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  // Límites del rango en hora de Madrid con el desfase real de cada fecha (+01:00 o +02:00) (#322): desde las 00:00
  // del primer día hasta antes de las 00:00 del día siguiente al último.
  const fromTs = madridDayStartIso(desde);
  const toTs = madridDayEndIso(hasta);
  const admin = createAdminClient();
  let rows: Cell[][] = [];

  // Por lotes de 200 ids (inChunks) y sin topes silenciosos (fetchAll): si una lectura falla, la descarga falla en
  // lugar de salir con nombres, emails o NIF vacíos.
  const creatorInfo = async (ids: string[]) => {
    const [cs, us] = await Promise.all([
      inChunks(ids, (chunk) => admin.from("creators").select("user_id, display_name, fiscal").in("user_id", chunk)),
      inChunks(ids, (chunk) => admin.rpc("auth_users_by_ids", { p_ids: chunk })),
    ]);
    const emails = new Map(us.map((u) => [u.id, u.email ?? ""]));
    const map = new Map<string, { name: string; email: string; fiscal_name: string; tax_id: string }>();
    for (const c of cs) {
      const f = (c.fiscal ?? {}) as { fiscal_name?: string; tax_id?: string };
      map.set(c.user_id, { name: c.display_name ?? "", email: emails.get(c.user_id) ?? "", fiscal_name: f.fiscal_name ?? "", tax_id: f.tax_id ?? "" });
    }
    return map;
  };
  const orgInfo = async () => new Map((await fetchAll((from, to) => admin.from("organizations").select("id, name, fiscal_name, fiscal_id").order("id").range(from, to))).map((o) => [o.id, o]));

  if (tipo === "cobros") {
    const list = await fetchAll((a, b) =>
      admin.from("payouts").select("*").or(`and(requested_at.gte.${fromTs},requested_at.lt.${toTs}),and(paid_at.gte.${fromTs},paid_at.lt.${toTs})`).order("requested_at").order("id").range(a, b),
    );
    const info = await creatorInfo(list.map((x) => x.creator_id));
    rows.push(["Id", "Creador", "Email", "Nombre fiscal", "NIF/CIF", "Estado", "Pedido", "Pagado", "Nº factura", "Bruto (€)", "% gestión", "Gestión Ritmya (€)", "Neto transferido (€)"]);
    for (const x of list) {
      const c = info.get(x.creator_id);
      rows.push([x.id, c?.name, c?.email, c?.fiscal_name, c?.tax_id, adminPayoutStatusText(x), date(x.requested_at), date(x.paid_at), x.invoice_number, eur(x.amount_cents), String(x.fee_pct).replace(".", ","), eur(x.fee_cents), eur(x.net_cents ?? x.amount_cents - x.fee_cents)]);
    }
    const paid = list.filter((x) => x.status === "paid" && !!x.paid_at && madridYmd(x.paid_at) >= desde && madridYmd(x.paid_at) <= hasta);
    rows.push([], ["TOTALES (cobros pagados)", "", "", "", "", `${paid.length} cobros`, "", "", "", eur(paid.reduce((a, x) => a + x.amount_cents, 0)), "", eur(paid.reduce((a, x) => a + x.fee_cents, 0)), eur(paid.reduce((a, x) => a + (x.net_cents ?? x.amount_cents - x.fee_cents), 0))]);
  } else if (tipo === "movimientos") {
    const list = await fetchAll((a, b) => admin.from("earnings").select("*").gte("created_at", fromTs).lt("created_at", toTs).order("created_at").order("id").range(a, b));
    const info = await creatorInfo(list.map((x) => x.creator_id));
    rows.push(["Id", "Fecha", "Creador", "Email", "Tipo", "Estado", "Campaña", "Sound", "Descripción", "Lo paga", "Importe (€)", "Id del cobro"]);
    for (const x of list) {
      const c = info.get(x.creator_id);
      rows.push([x.id, date(x.created_at), c?.name, c?.email, adminEarningKindLabel(x), earningStatusText(x), x.campaign_name, x.sound, x.description, x.cost_bearer === "org" ? "Organización" : x.cost_bearer === "viralizamos" ? "Ritmya" : "", eur(x.amount_cents), x.payout_id]);
    }
    rows.push([]);
    const live = list.filter((x) => x.status !== "cancelled");
    for (const k of ["video", "bonus", "referral", "adjustment"] as Earning["kind"][]) {
      const xs = live.filter((x) => x.kind === k);
      if (xs.length) rows.push([`TOTAL ${adminEarningKindLabel({ kind: k, amount_cents: 1 }).replace(/:.*/, "")}`, "", "", "", "", `${xs.length}`, "", "", "", "", eur(xs.reduce((a, x) => a + x.amount_cents, 0))]);
    }
    rows.push(["TOTAL (sin cancelados)", "", "", "", "", `${live.length}`, "", "", "", "", eur(live.reduce((a, x) => a + x.amount_cents, 0))]);
  } else if (tipo === "organizaciones") {
    const list = await fetchAll((a, b) => admin.from("org_transactions").select("*").gte("created_at", fromTs).lt("created_at", toTs).order("created_at").order("id").range(a, b));
    const orgs = await orgInfo();
    // «Margen Ritmya»: lo que se queda Ritmya de cada vídeo pagado (el precio menos lo que recibe el creador, su 10 %).
    rows.push(["Id", "Fecha", "Organización", "Razón social", "CIF", "Tipo", "Motivo", "% servicio", "Importe (€)", "Margen Ritmya (€)", "Campaña", "Anula a"]);
    // Tipo del movimiento del creador ligado (bonus o vídeo) para la etiqueta, como en el panel de la organización.
    const kinds = await earningKinds(list.map((x) => x.earning_id));
    // Cada anulación suma en el tipo del movimiento que anula (un ingreso anulado resta de ingresos), como
    // org_money_summary. El original puede quedar fuera de las fechas: se lee aparte (también para «Anula a»).
    const original = new Map<string, { kind: OrgTxKind; created_at: string; amount_cents: number }>(list.map((x) => [x.id, x]));
    const missing = [...new Set(list.map((x) => x.reversal_of).filter((r): r is string => !!r && !original.has(r)))];
    if (missing.length) for (const r of await inChunks(missing, (ids) => admin.from("org_transactions").select("id, kind, created_at, amount_cents").in("id", ids))) original.set(r.id, r);
    const kindOf = new Map<string, OrgTxKind>([...original].map(([id, x]) => [id, x.kind]));
    // «Campaña» con su nombre y «Anula a» legible (tipo, fecha e importe del movimiento anulado), no ids.
    const campIds = [...new Set(list.map((x) => x.campaign_id).filter((c): c is string => !!c))];
    const campName = new Map(campIds.length ? (await inChunks(campIds, (ids) => admin.from("campaigns").select("id, name").in("id", ids))).map((c) => [c.id, c.name]) : []);
    const reversed = (id: string | null) => {
      if (!id) return "";
      const o = original.get(id);
      return o ? `${ORG_TX_LABEL[o.kind] ?? o.kind} del ${date(o.created_at)} (${eur(o.amount_cents)} €)` : id;
    };
    for (const x of list) {
      const o = orgs.get(x.org_id);
      rows.push([x.id, date(x.created_at), o?.name, o?.fiscal_name, o?.fiscal_id, orgTxLabel(x, x.earning_id ? kinds.get(x.earning_id) : null), x.reason, x.service_pct != null ? String(x.service_pct).replace(".", ",") : "", eur(x.amount_cents), x.margin_cents ? eur(x.margin_cents) : "", x.campaign_id ? campName.get(x.campaign_id) ?? x.campaign_id : "", reversed(x.reversal_of)]);
    }
    rows.push([]);
    const totalKind = (x: { kind: OrgTxKind; reversal_of: string | null }) => (x.reversal_of ? kindOf.get(x.reversal_of) ?? x.kind : x.kind);
    for (const k of ["deposit", "fee", "charge", "refund", "adjustment", "service_fee"] as OrgTxKind[]) {
      const xs = list.filter((x) => totalKind(x) === k);
      if (xs.length) rows.push([`TOTAL ${ORG_TX_LABEL[k]}`, "", "", "", "", `${xs.length}`, k === "fee" ? "Comisión de servicio cobrada (en positivo)" : "", "", eur(k === "fee" ? -xs.reduce((a, x) => a + x.amount_cents, 0) : xs.reduce((a, x) => a + x.amount_cents, 0))]);
    }
    // Margen de Ritmya en los vídeos pagados (las anulaciones lo devuelven con el signo contrario).
    const margins = list.filter((x) => x.margin_cents);
    if (margins.length) rows.push(["TOTAL Margen Ritmya en vídeos", "", "", "", "", `${margins.length}`, "Lo que se queda Ritmya de cada vídeo pagado", "", "", eur(margins.reduce((a, x) => a + Number(x.margin_cents), 0))]);
  } else {
    const list = await fetchAll((a, b) => admin.from("org_invoices").select("*").gte("issued_at", desde).lte("issued_at", hasta).order("issued_at").order("id").range(a, b));
    const orgs = await orgInfo();
    rows.push(["Número", "Fecha", "Organización", "Razón social", "CIF", "Concepto", "Importe (€)", "Estado", "Anulada el", "Motivo de anulación", "Rectifica a", "Motivo de rectificación"]);
    for (const x of list) {
      const o = orgs.get(x.org_id);
      rows.push([x.number, date(x.issued_at), o?.name, o?.fiscal_name, o?.fiscal_id, x.concept, eur(x.amount_cents), x.status === "void" ? "Anulada" : x.rectifies_id ? "Rectificativa" : x.status === "paid" ? "Pagada" : "Pendiente", date(x.voided_at), x.void_reason, x.rectifies_number, x.rect_reason]);
    }
    const valid = list.filter((x) => x.status !== "void");
    rows.push([], ["TOTAL emitido (sin anuladas, con rectificativas restando)", "", "", "", "", `${valid.length} facturas`, eur(valid.reduce((a, x) => a + x.amount_cents, 0))], ["TOTAL pendiente de cobro", "", "", "", "", "", eur(valid.filter((x) => x.status === "pending").reduce((a, x) => a + x.amount_cents, 0))]);
  }

  await audit(s.userId, "admin.export", "export", tipo, { tipo, desde, hasta, rows: rows.length });
  const body = toCsv(rows);
  rows = [];
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="ritmya-${tipo}-${desde}_${hasta}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
