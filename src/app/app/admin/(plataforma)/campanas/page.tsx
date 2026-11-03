import Link from "next/link";
import { Empty, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { CAMPAIGN_STATUS } from "@/lib/org-types";
import { formatEur } from "@/lib/pricing";
import { CampaignRowActions } from "./CampaignForms";

export default async function AdminCampaigns() {
  await requireRole("admin");
  const admin = createAdminClient();
  const [{ data: campaigns }, { data: orgs }, { data: apps }] = await Promise.all([
    admin.from("campaigns").select("*").order("created_at", { ascending: false }).limit(300),
    admin.from("organizations").select("id, name"),
    admin.from("campaign_applications").select("campaign_id, status"),
  ]);
  const orgName = (id: string) => orgs?.find((o) => o.id === id)?.name ?? "—";
  return (
    <>
      <PageTitle title="Campañas" intro="Las creas tú para una organización; su equipo la aprueba desde su panel y los creadores se apuntan desde el suyo." actions={<Link href="/app/admin/campanas/nueva" className="btn-primary">+ Nueva campaña</Link>} />
      {!campaigns?.length ? (
        <Empty title="Todavía no hay campañas" text="Crea la primera para un artista o sello." />
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-card)] border border-border bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-background text-left text-xs uppercase tracking-wide text-muted">
              <tr><th className="px-4 py-3">Campaña</th><th className="px-4 py-3">Organización</th><th className="px-4 py-3 text-right">Presupuesto</th><th className="px-4 py-3 text-right">Apuntados</th><th className="px-4 py-3">Fechas</th><th className="px-4 py-3">Estado</th><th className="px-4 py-3"></th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {campaigns.map((c) => {
                const a = (apps ?? []).filter((x) => x.campaign_id === c.id);
                return (
                  <tr key={c.id} className="hover:bg-background/60">
                    <td className="px-4 py-3">
                      <Link href={`/app/admin/campanas/${c.id}`} className="font-medium text-brand hover:underline">{c.name}</Link>
                      <div className="text-xs text-muted">{[c.artist_name, c.song_title].filter(Boolean).join(" – ")}</div>
                    </td>
                    <td className="px-4 py-3"><Link href={`/app/admin/artistas/${c.org_id}`} className="hover:underline">{orgName(c.org_id)}</Link></td>
                    <td className="px-4 py-3 text-right">{c.budget_cents ? formatEur(c.budget_cents) : "—"}</td>
                    <td className="px-4 py-3 text-right">{a.filter((x) => x.status === "accepted").length} <span className="text-xs text-muted">/ {a.length}</span></td>
                    <td className="px-4 py-3 text-xs text-muted">{c.start_date ?? "—"} → {c.end_date ?? "—"}</td>
                    <td className="px-4 py-3"><span className={`badge ${CAMPAIGN_STATUS[c.status].light}`}>{CAMPAIGN_STATUS[c.status].label}</span></td>
                    <td className="px-2 py-3"><CampaignRowActions id={c.id} name={c.name} status={c.status} /></td>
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
