import Link from "next/link";
import { Card, PageTitle } from "@/components/app/ui";
import { Pagination, pageRange, redirectPastEnd } from "@/components/app/Pagination";
import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatMoney } from "@/lib/pricing";
import { must, mustCount } from "@/lib/must";
import { isoDaysAgo, waitingFor } from "@/lib/admin-labels";
import { formatDateEs } from "@/lib/dates";
import { invoiceStatusLabel } from "@/lib/invoices";
import { z } from "@/lib/validation";
import { InvoiceIssuePicker, OrgInvoiceRectify } from "../../artistas/OrgMoneyForms";

const ESTADOS = {
  todas: "Todas",
  pendientes: "Pendientes de cobro",
  vencidas: "Sin cobrar (más de 30 días)",
  pagadas: "Pagadas",
  rectificativas: "Rectificativas",
  anuladas: "Anuladas",
} as const;

const filters = z.object({
  estado: z.enum(Object.keys(ESTADOS) as [keyof typeof ESTADOS, ...(keyof typeof ESTADOS)[]]).optional().catch(undefined),
  q: z.string().trim().max(80).optional().catch(undefined),
  desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined),
  hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined),
  pagina: z.string().optional(),
});

const BASE = "/app/admin/dinero/facturas";

/**
 * Todas las facturas emitidas a organizaciones (23/11/2026), con filtros (estado, búsqueda por número, concepto u
 * organización, fechas). «Sin cobrar (más de 30 días)» es el «Ver todos» de la bandeja (la regla de
 * admin_counts.invoices_overdue). Desde aquí se descarga el PDF y se emite una rectificativa; cobrar o anular, en la
 * ficha de cada organización.
 */
export default async function InvoicesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireRole("admin");
  const canMoney = hasPermission(s.profile, "money.adjust");
  const canPdf = canMoney || hasPermission(s.profile, "money.pay");
  const f = filters.parse(await searchParams);
  const estado = f.estado ?? "todas";
  const { page, from, to, size } = pageRange(f.pagina);
  const admin = createAdminClient();

  // Búsqueda: número o concepto de la factura, o nombre de la organización (sin caracteres que rompan el filtro).
  const term = (f.q ?? "").replace(/[%,()*\\]/g, " ").trim();
  const matchOrgs = term ? must(await admin.from("organizations").select("id").ilike("name", `%${term}%`).limit(200), "organizaciones") ?? [] : [];

  let q = admin
    .from("org_invoices")
    .select("id, org_id, number, concept, amount_cents, total_cents, vat_pct, issued_at, status, rectifies_id, rect_reason, void_reason, file_path", { count: "exact" })
    .order("issued_at", { ascending: estado === "vencidas" })
    .order("number", { ascending: estado === "vencidas" })
    .range(from, to);
  if (estado === "pendientes") q = q.eq("status", "pending");
  if (estado === "vencidas") q = q.eq("status", "pending").lt("issued_at", isoDaysAgo(30).slice(0, 10));
  if (estado === "pagadas") q = q.eq("status", "paid").is("rectifies_id", null);
  if (estado === "rectificativas") q = q.not("rectifies_id", "is", null);
  if (estado === "anuladas") q = q.eq("status", "void");
  if (term) q = q.or([`number.ilike.%${term}%`, `concept.ilike.%${term}%`, ...(matchOrgs.length ? [`org_id.in.(${matchOrgs.map((o) => o.id).join(",")})`] : [])].join(","));
  const badRange = !!f.desde && !!f.hasta && f.desde > f.hasta;
  if (f.desde) q = q.gte("issued_at", f.desde);
  if (f.hasta) q = q.lte("issued_at", f.hasta);
  const params = { estado: f.estado, q: f.q || undefined, desde: f.desde, hasta: f.hasta };
  const res = badRange ? { data: [], error: null, count: 0 } : await q;
  redirectPastEnd(res, { page, size, base: BASE, params });
  const { rows, count } = mustCount(res, "facturas");

  const orgIds = [...new Set(rows.map((i) => i.org_id))];
  const ids = rows.filter((i) => !i.rectifies_id).map((i) => i.id);
  const [orgs, rects] = await Promise.all([
    orgIds.length ? must(await admin.from("organizations").select("id, name").in("id", orgIds), "organizaciones") ?? [] : [],
    ids.length ? must(await admin.from("org_invoices").select("rectifies_id, total_cents").in("rectifies_id", ids).neq("status", "void"), "rectificativas") ?? [] : [],
  ]);
  const orgName = new Map(orgs.map((o) => [o.id, o.name]));
  // Para emitir desde aquí: todas las organizaciones, por nombre.
  const allOrgs = canMoney ? must(await admin.from("organizations").select("id, name").order("name").limit(2000), "organizaciones") ?? [] : [];
  const rectified = new Map<string, number>();
  for (const r of rects) if (r.rectifies_id) rectified.set(r.rectifies_id, (rectified.get(r.rectifies_id) ?? 0) - Number(r.total_cents));

  return (
    <>
      <PageTitle
        title="Facturas"
        intro="Todas las facturas emitidas a organizaciones. Desde aquí se emiten facturas nuevas y, para devolver dinero de una factura (p. ej. una organización que se va), rectificativas; cobrarlas o anularlas, desde la ficha de cada organización."
        actions={<Link href="/app/admin/dinero" className="btn-ghost">← Cobros</Link>}
      />
      {canMoney && (
        <Card className="mb-4">
          <details>
            <summary className="cursor-pointer text-sm font-semibold">+ Emitir factura</summary>
            <div className="mt-3"><InvoiceIssuePicker orgs={allOrgs} /></div>
          </details>
        </Card>
      )}
      <Card className="mb-4">
        <form className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-5" aria-label="Filtros">
          <div>
            <label className="label" htmlFor="f-estado">Estado</label>
            <select id="f-estado" name="estado" className="input" defaultValue={estado}>
              {Object.entries(ESTADOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-q">Buscar</label>
            <input id="f-q" name="q" className="input" placeholder="Nº, concepto u organización" defaultValue={f.q ?? ""} />
          </div>
          <div>
            <label className="label" htmlFor="f-desde">Desde</label>
            <input id="f-desde" name="desde" type="date" className="input" defaultValue={f.desde ?? ""} />
          </div>
          <div>
            <label className="label" htmlFor="f-hasta">Hasta</label>
            <input id="f-hasta" name="hasta" type="date" className="input" defaultValue={f.hasta ?? ""} />
          </div>
          <div className="self-end"><button className="btn-primary w-full">Filtrar</button></div>
        </form>
      </Card>
      <Card>
        {badRange && <p role="alert" className="mb-3 text-sm text-danger">La fecha «Desde» es posterior a «Hasta»: cambia el rango.</p>}
        {rows.length ? (
          <ul className="divide-y divide-border text-sm">
            {rows.map((i) => {
              const done = rectified.get(i.id) ?? 0;
              const overdue = i.status === "pending" && i.issued_at < isoDaysAgo(30).slice(0, 10);
              const badge = i.status === "void" ? "bg-border text-muted" : i.rectifies_id ? "bg-brand/15 text-brand" : i.status === "paid" ? "bg-ok/15 text-ok" : "bg-warn/15 text-warn";
              return (
                <li key={i.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className={`min-w-0 flex-1 basis-64 ${i.status === "void" ? "opacity-60" : ""}`}>
                    <span className="font-medium">{i.number}</span> · <strong>{formatMoney(i.amount_cents)}</strong> ·{" "}
                    <Link href={`/app/admin/artistas/${i.org_id}`} className="hover:underline">{orgName.get(i.org_id) ?? "organización"}</Link>
                    <span className="text-muted"> · {formatDateEs(i.issued_at)}{i.concept ? ` · ${i.concept}` : ""}</span>
                    {i.rect_reason && <span className="text-xs text-muted"> · motivo: {i.rect_reason}</span>}
                    {done > 0 && <span className="text-xs text-brand"> · rectificada {formatMoney(done)}{done >= i.total_cents ? " (entera)" : ""}</span>}
                    {i.void_reason && <span className="text-xs text-muted"> · anulada: {i.void_reason}</span>}
                    {overdue && <span className="text-xs text-danger"> · sin cobrar {waitingFor(i.issued_at)}</span>}
                  </span>
                  <span className={`badge ${badge}`}>{invoiceStatusLabel(i)}</span>
                  {/* Generada o subida, el mismo enlace: la ruta dibuja el PDF o abre el archivo subido. */}
                  {canPdf && <a href={`${BASE}/pdf?id=${i.id}`} target="_blank" rel="noreferrer" className="btn-ghost px-2 text-xs">PDF<span className="sr-only"> de la factura {i.number}</span></a>}
                  <Link href={`/app/admin/artistas/${i.org_id}`} className="btn-ghost px-2 text-xs">Gestionar</Link>
                  {canMoney && !i.rectifies_id && i.status !== "void" && (
                    <OrgInvoiceRectify id={i.id} orgId={i.org_id} orgName={orgName.get(i.org_id) ?? "la organización"} number={i.number} remainingCents={i.total_cents - done} vatPct={Number(i.vat_pct)} />
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          !badRange && <p className="text-sm text-muted">No hay facturas con estos filtros.</p>
        )}
        <Pagination base={BASE} params={params} page={page} size={size} total={count} shown={rows.length} label="facturas" />
      </Card>
    </>
  );
}
