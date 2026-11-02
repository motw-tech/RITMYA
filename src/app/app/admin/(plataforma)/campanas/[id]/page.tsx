import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { CAMPAIGN_STATUS } from "@/lib/org-types";
import { formatEur, formatNumber } from "@/lib/pricing";
import { primaryAccount } from "@/lib/creators";
import { ApplicationButtons, DeleteCampaignButton, EditCampaignForm, StatusButtons } from "../CampaignForms";

const APP_LABEL: Record<string, [string, string]> = { requested: ["Pide entrar", "bg-warn/15 text-warn"], accepted: ["Dentro", "bg-ok/15 text-ok"], rejected: ["Rechazado", "bg-danger/15 text-danger"], withdrawn: ["Se retiró", "bg-border text-muted"] };

export default async function AdminCampaignDetail({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("admin");
  const { id } = await params;
  const admin = createAdminClient();
  const [{ data: c }, { data: orgs }, { data: apps }] = await Promise.all([
    admin.from("campaigns").select("*").eq("id", id).maybeSingle(),
    admin.from("organizations").select("id, name").order("name"),
    admin.from("campaign_applications").select("*").eq("campaign_id", id).order("created_at"),
  ]);
  if (!c) notFound();
  const creatorIds = (apps ?? []).map((a) => a.creator_id);
  const [{ data: creators }, { data: accounts }] = await Promise.all([
    creatorIds.length ? admin.from("creators").select("user_id, display_name, price_cents, audience_country").in("user_id", creatorIds) : Promise.resolve({ data: [] as never[] }),
    creatorIds.length ? admin.from("creator_accounts").select("*").in("creator_id", creatorIds) : Promise.resolve({ data: [] as never[] }),
  ]);
  const st = CAMPAIGN_STATUS[c.status];

  return (
    <>
      <PageTitle
        title={c.name}
        intro={`${orgs?.find((o) => o.id === c.org_id)?.name ?? ""} · ${[c.artist_name, c.song_title].filter(Boolean).join(" – ")}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className={`badge ${st.light}`}>{st.label}</span>
            <Link href="/app/admin/campanas" className="btn-ghost">← Volver</Link>
          </div>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
        <div className="space-y-6">
          <Card title="Estado">
            <p className="mb-3 text-sm text-muted">{st.hint}</p>
            <StatusButtons id={c.id} status={c.status} />
            {c.org_note && (
              <div className="mt-4 rounded-lg border border-border bg-background px-3 py-2 text-sm">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">Nota de la organización</p>
                <p className="mt-1 whitespace-pre-wrap">{c.org_note}</p>
                {c.org_decided_at && <p className="mt-1 text-xs text-muted">{new Date(c.org_decided_at).toLocaleString("es-ES")}</p>}
              </div>
            )}
          </Card>
          <Card title={`Creadores apuntados (${apps?.length ?? 0})`}>
            {apps?.length ? (
              <ul className="divide-y divide-border text-sm">
                {apps.map((a) => {
                  const cr = creators?.find((x) => x.user_id === a.creator_id);
                  const main = primaryAccount((accounts ?? []).filter((x) => x.creator_id === a.creator_id));
                  const [label, cls] = APP_LABEL[a.status] ?? [a.status, ""];
                  return (
                    <li key={a.id} className="flex flex-wrap items-center gap-2 py-2.5">
                      <div className="min-w-0 flex-1">
                        <Link href={`/app/admin/creadores/${a.creator_id}`} className="font-medium text-brand hover:underline">{cr?.display_name ?? "Creador"}</Link>
                        <p className="text-xs text-muted">{main ? `${main.platform} @${main.handle} · ${formatNumber(main.median_views_30d)} views` : "sin cuenta"} · {formatEur(cr?.price_cents ?? null)}/vídeo{a.message ? ` · "${a.message}"` : ""}</p>
                      </div>
                      <span className={`badge ${cls}`}>{label}</span>
                      <ApplicationButtons id={a.id} campaignId={c.id} status={a.status} />
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-muted">Nadie todavía. Los creadores ven la campaña cuando está aprobada o en marcha.</p>
            )}
          </Card>
        </div>
        <div className="space-y-6">
          <Card title="Datos de la campaña">
            <EditCampaignForm campaign={c} orgs={orgs ?? []} />
          </Card>
          <Card title="Zona peligrosa">
            <DeleteCampaignButton id={c.id} name={c.name} />
          </Card>
        </div>
      </div>
    </>
  );
}
