import Link from "next/link";
import { Empty, PageTitle } from "@/components/app/ui";
import { FilterPills, Pagination, pageRange, redirectPastEnd } from "@/components/app/Pagination";
import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatMoney } from "@/lib/pricing";
import { mustCount } from "@/lib/must";
import { formatDateEs } from "@/lib/dates";
import { PROPOSAL_STATUS, proposalStatus, todayMadrid } from "@/lib/proposals";
import { z } from "@/lib/validation";

const filters = z.object({
  estado: z.enum(["all", "draft", "sent", "accepted", "expired"]).catch("all"),
  q: z.string().trim().max(80).catch(""),
  pagina: z.string().optional(),
});

/** Propuestas comerciales para artistas, sellos y distribuidoras, con su estado. */
export default async function AdminProposals({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireRole("admin");
  const canManage = hasPermission(s.profile, "platform.manage");
  const f = filters.parse({ q: "", ...(await searchParams) });
  const { page, from, to, size } = pageRange(f.pagina);
  const today = todayMadrid();
  const admin = createAdminClient();
  let q = admin.from("proposals").select("id, recipient_name, recipient_company, recipient_email, total_cents, status, valid_until, created_at, sent_at", { count: "exact" }).order("created_at", { ascending: false }).range(from, to);
  // «Caducada» no se guarda: pasó la validez sin aceptarla.
  if (f.estado === "accepted") q = q.eq("status", "accepted");
  else if (f.estado === "expired") q = q.neq("status", "accepted").lt("valid_until", today);
  else if (f.estado !== "all") q = q.eq("status", f.estado).gte("valid_until", today);
  if (f.q) {
    const t = f.q.replace(/[%_,()]/g, " ");
    q = q.or(`recipient_name.ilike.%${t}%,recipient_company.ilike.%${t}%,recipient_email.ilike.%${t}%`);
  }
  const res = await q;
  const params = { estado: f.estado, q: f.q || undefined };
  redirectPastEnd(res, { page, size, base: "/app/admin/propuestas", params });
  const { rows, count } = mustCount(res, "propuestas");

  return (
    <>
      <PageTitle
        title="Propuestas comerciales"
        intro="Prepara una propuesta con precios y descuentos para un artista, sello o distribuidora y compártela con un enlace: la pueden ver, guardar en PDF y aceptar."
        actions={canManage ? <Link href="/app/admin/propuestas/nueva" className="btn-primary">+ Nueva propuesta</Link> : undefined}
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <FilterPills base="/app/admin/propuestas" params={params} name="estado" value={f.estado} options={[["all", "Todas"], ["draft", "Borradores"], ["sent", "Enviadas"], ["accepted", "Aceptadas"], ["expired", "Caducadas"]]} label="Estado" />
        <form className="flex w-full gap-2 sm:ml-auto sm:w-auto" role="search">
          <input type="hidden" name="estado" value={f.estado} />
          <label className="sr-only" htmlFor="buscar-propuesta">Buscar propuestas</label>
          <input id="buscar-propuesta" className="input sm:max-w-64" name="q" defaultValue={f.q} placeholder="Nombre, empresa o email" />
          <button className="btn-secondary">Buscar</button>
        </form>
      </div>
      {!rows.length ? (
        f.q || f.estado !== "all" ? <Empty title="Ninguna propuesta con estos filtros" /> : <Empty title="Todavía no hay propuestas" text="Crea la primera: presupuesto, servicios y descuentos, y envíala con un enlace." />
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-card)] border border-border bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-background text-left text-xs uppercase tracking-wide text-muted">
              <tr><th className="px-4 py-2">Para</th><th className="px-4 py-2">Estado</th><th className="px-4 py-2 text-right">Total sin IVA</th><th className="px-4 py-2">Válida hasta</th><th className="px-4 py-2">Creada</th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((p) => {
                const st = PROPOSAL_STATUS[proposalStatus(p, today)];
                return (
                  <tr key={p.id} className="hover:bg-background/60">
                    <td className="px-4 py-2">
                      <Link href={`/app/admin/propuestas/${p.id}`} className="font-medium hover:underline">{p.recipient_company || p.recipient_name}</Link>
                      <span className="block text-xs text-muted">{[p.recipient_company ? p.recipient_name : null, p.recipient_email].filter(Boolean).join(" · ") || "—"}</span>
                    </td>
                    <td className="px-4 py-2"><span className={`badge ${st.tone}`}>{st.label}</span></td>
                    <td className="px-4 py-2 text-right font-medium tabular-nums">{formatMoney(Number(p.total_cents))}</td>
                    <td className="px-4 py-2 text-xs text-muted">{formatDateEs(`${p.valid_until}T12:00:00Z`)}</td>
                    <td className="px-4 py-2 text-xs text-muted">{formatDateEs(p.created_at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pagination base="/app/admin/propuestas" params={params} page={page} size={size} total={count} shown={rows.length} label="propuestas" />
    </>
  );
}
