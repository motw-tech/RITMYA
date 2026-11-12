import Link from "next/link";
import { Card, Empty, PageTitle } from "@/components/app/ui";
import { Pagination, pageRange, redirectPastEnd } from "@/components/app/Pagination";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatMoney } from "@/lib/pricing";
import { must, mustCount } from "@/lib/must";
import { isoDaysAgo, waitingFor } from "@/lib/admin-labels";
import { formatDateEs } from "@/lib/dates";
import { z } from "@/lib/validation";

const filters = z.object({ pagina: z.string().optional() });

/**
 * «Ver todos» de la bandeja: facturas a organizaciones pendientes de cobro emitidas hace más de 30 días (la misma
 * regla que admin_counts.invoices_overdue). Se cobran o anulan desde la ficha de cada organización.
 */
export default async function OverdueInvoicesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireRole("admin");
  const f = filters.parse(await searchParams);
  const { page, from, to, size } = pageRange(f.pagina);
  const admin = createAdminClient();
  const res = await admin.from("org_invoices").select("id, org_id, number, concept, amount_cents, issued_at", { count: "exact" }).eq("status", "pending").lt("issued_at", isoDaysAgo(30).slice(0, 10)).order("issued_at").order("id").range(from, to);
  redirectPastEnd(res, { page, size, base: "/app/admin/dinero/facturas", params: {} });
  const { rows, count } = mustCount(res, "facturas sin cobrar");
  const orgIds = [...new Set(rows.map((i) => i.org_id))];
  const orgs = orgIds.length ? must(await admin.from("organizations").select("id, name").in("id", orgIds), "organizaciones") ?? [] : [];
  const orgName = new Map(orgs.map((o) => [o.id, o.name]));
  return (
    <>
      <PageTitle title="Facturas sin cobrar" intro="Facturas a organizaciones pendientes de cobro emitidas hace más de 30 días. Márcalas como cobradas o anúlalas desde la ficha de cada organización." actions={<Link href="/app/admin/dinero" className="btn-secondary">Volver a Cobros</Link>} />
      {rows.length ? (
        <Card>
          <ul className="divide-y divide-border text-sm">
            {rows.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="flex-1">
                  <Link href={`/app/admin/artistas/${i.org_id}`} className="font-medium hover:underline">{orgName.get(i.org_id) ?? "organización"}</Link> · factura {i.number} · {formatMoney(i.amount_cents)}
                  {i.concept ? <span className="text-muted"> · {i.concept}</span> : null}
                  <span className="text-xs text-danger"> · emitida el {formatDateEs(i.issued_at)} ({waitingFor(i.issued_at)})</span>
                </span>
                {/* Generada o subida, el mismo enlace: la ruta dibuja el PDF o abre el archivo subido. */}
                <a href={`/app/admin/dinero/facturas/pdf?id=${i.id}`} target="_blank" rel="noreferrer" className="btn-ghost text-xs">PDF<span className="sr-only"> de la factura {i.number}</span></a>
                <Link href={`/app/admin/artistas/${i.org_id}`} className="btn-secondary text-xs">Gestionar</Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : (
        <Empty title="No hay facturas sin cobrar de más de 30 días" />
      )}
      <Pagination base="/app/admin/dinero/facturas" params={{}} page={page} size={size} total={count} shown={rows.length} label="facturas" />
    </>
  );
}
