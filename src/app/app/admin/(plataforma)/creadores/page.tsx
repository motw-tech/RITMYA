import Link from "next/link";
import { PageTitle, StatusBadge, Empty } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatEur, formatNumber } from "@/lib/pricing";
import { primaryAccount } from "@/lib/creators";
import type { ReviewStatus } from "@/lib/database.types";
import { DeleteCreatorButton } from "./DeleteCreatorButton";
import { ViewAsButton } from "@/components/app/ViewAsButton";

const FILTERS: { value: ReviewStatus | "all"; label: string }[] = [
  { value: "all", label: "Todos" },
  { value: "pending", label: "Pendientes" },
  { value: "approved", label: "Aprobados" },
  { value: "rejected", label: "Rechazados" },
  { value: "incomplete", label: "Incompletos" },
  { value: "suspended", label: "Suspendidos" },
];

export default async function AdminCreators({ searchParams }: { searchParams: Promise<{ estado?: string; q?: string }> }) {
  await requireRole("admin");
  const { estado = "all", q = "" } = await searchParams;
  const admin = createAdminClient();

  let query = admin.from("creators").select("*").order("updated_at", { ascending: false }).limit(200);
  if (estado !== "all") query = query.eq("review_status", estado as ReviewStatus);
  if (q) query = query.ilike("display_name", `%${q}%`);
  const { data: creators } = await query;
  const ids = (creators ?? []).map((c) => c.user_id);
  const [{ data: accounts }, { data: profiles }] = await Promise.all([
    ids.length ? admin.from("creator_accounts").select("*").in("creator_id", ids) : Promise.resolve({ data: [] as never[] }),
    ids.length ? admin.from("profiles").select("id, country, status").in("id", ids) : Promise.resolve({ data: [] as never[] }),
  ]);
  const emails = new Map<string, string>();
  if (ids.length) {
    // Solo los emails de los creadores de esta página (sin descargar toda la lista de usuarios de Auth).
    const { data } = await admin.rpc("auth_users_by_ids", { p_ids: ids });
    for (const u of data ?? []) emails.set(u.id, u.email ?? "");
  }
  const accByCreator = new Map<string, typeof accounts>();
  for (const a of accounts ?? []) accByCreator.set(a.creator_id, [...(accByCreator.get(a.creator_id) ?? []), a]);
  const profById = new Map((profiles ?? []).map((p) => [p.id, p]));

  return (
    <>
      <PageTitle title="Creadores" intro="Todos los registrados, estén donde estén del asistente. Entra en uno para editarlo, aprobarlo o borrarlo." actions={<Link href="/app/admin/creadores/nuevo" className="btn-primary">+ Nuevo creador</Link>} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <Link key={f.value} href={`/app/admin/creadores?estado=${f.value}${q ? `&q=${encodeURIComponent(q)}` : ""}`} className={`rounded-full px-3 py-1.5 text-sm ${estado === f.value ? "bg-foreground text-white" : "border border-border hover:bg-foreground/5"}`}>
            {f.label}
          </Link>
        ))}
        <form className="ml-auto flex gap-2">
          <input type="hidden" name="estado" value={estado} />
          <input className="input max-w-56" name="q" defaultValue={q} placeholder="Buscar por nombre" />
          <button className="btn-secondary">Buscar</button>
        </form>
      </div>

      {!creators?.length ? (
        <Empty title="No hay creadores en este estado" />
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-card)] border border-border bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-background text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-3">Creador</th>
                <th className="px-4 py-3">Cuenta principal</th>
                <th className="px-4 py-3 text-right">Mediana views</th>
                <th className="px-4 py-3 text-right">Sugerido</th>
                <th className="px-4 py-3 text-right">Precio</th>
                <th className="px-4 py-3">Audiencia</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {creators.map((c) => {
                const main = primaryAccount(accByCreator.get(c.user_id) ?? []);
                const p = profById.get(c.user_id);
                return (
                  <tr key={c.user_id} className="hover:bg-background/60">
                    <td className="px-4 py-3">
                      <Link href={`/app/admin/creadores/${c.user_id}`} className="font-medium text-brand hover:underline">
                        {c.display_name || "(sin nombre)"}
                      </Link>
                      <div className="text-xs text-muted">{emails.get(c.user_id) ?? ""}{p?.status === "suspended" ? " · cuenta suspendida" : ""}</div>
                    </td>
                    <td className="px-4 py-3">
                      {main ? (
                        <a className="hover:underline" href={main.url ?? "#"} target="_blank" rel="noreferrer">
                          {main.platform} · @{main.handle}
                        </a>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                      {main && <div className="text-xs text-muted">{main.verified ? "verificado" : "sin verificar"}</div>}
                    </td>
                    <td className="px-4 py-3 text-right">{formatNumber(main?.median_views_30d)}</td>
                    <td className="px-4 py-3 text-right">{formatEur(c.suggested_price_cents)}</td>
                    <td className="px-4 py-3 text-right font-medium">{formatEur(c.price_cents)}</td>
                    <td className="px-4 py-3 text-xs text-muted">{c.audience_country ?? "ES"} · ×{Number(c.audience_factor ?? 1).toLocaleString("es-ES")}</td>
                    <td className="px-4 py-3"><StatusBadge status={c.review_status} /></td>
                    <td className="px-4 py-3 text-right whitespace-nowrap"><ViewAsButton userId={c.user_id} label="Ver panel" /> <DeleteCreatorButton id={c.user_id} name={c.display_name || emails.get(c.user_id) || "este creador"} small /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
