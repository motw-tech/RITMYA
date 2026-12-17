import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { notFound } from "next/navigation";
import { Banner, Notice, Panel } from "@/components/app/creator/ui";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { getOrgForCampaign } from "@/lib/orgs";
import { orgFreeShownCents } from "@/lib/campaign-flow";
import { campaignEditMode } from "@/lib/campaign-rules";
import { FIELD_LABEL, type ChangeField } from "@/lib/campaign-form";
import { CAMPAIGN_STATUS } from "@/lib/org-types";
import { formatDateTimeEs } from "@/lib/dates";
import { must } from "@/lib/must";
import { OrgCampaignForm } from "../../CampaignForm";
import { artistCampaignView } from "@/lib/artist-campaign-view";
import { toOrgGross } from "@/lib/economics";
import { campaignServicePct } from "@/lib/campaign-service";
import { getServicePrices } from "@/lib/config";
import { CancelChangeRequest } from "./CancelChangeRequest";

export default async function EditOrgCampaign({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireRole("artist");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const bundle = await getOrgForCampaign(s, id);
  if (!bundle) notFound();
  // Auditoría 14/11/2026: campañas, propuestas y vídeos guardan importes en neto; el artista ya no los lee con su sesión
  // (RLS) sino aquí, en el servidor, y la campaña se valida contra su organización antes de pintar nada.
  const supabase = createAdminClient();
  // Una lectura que falla lanza (must): no puede pasar por «campaña no encontrada» ni por «sin cambios pendientes».
  const [cRes, pendingRes, free] = await Promise.all([
    supabase.from("campaigns").select("*").eq("id", id).eq("org_id", bundle.org.id).neq("status", "draft").maybeSingle(),
    supabase.from("campaign_change_requests").select("id, changes, created_at").eq("campaign_id", id).eq("status", "pending").maybeSingle(),
    // Saldo libre con el % de cada campaña (DIN-01/DIN-2): la misma cifra que «Libre para campañas nuevas».
    orgFreeShownCents(bundle.org.id),
  ]);
  const c = must(cRes, "campaña");
  const pending = must(pendingRes, "cambios pendientes");
  if (!c) notFound();
  const mode = campaignEditMode(c.status);
  return (
    <>
      <Link href={`/app/artista/campanas/${c.id}`} className="mb-4 inline-flex min-h-11 items-center gap-1 text-xs text-muted hover:text-foreground"><Icon name="arrow" size={14} className="rotate-180" /> Volver a la campaña</Link>
      <Banner icon="campaigns" title={mode === "request" ? "Proponer cambios en" : "Editar"} highlight={c.name} subtitle={`Estado: ${CAMPAIGN_STATUS[c.status].label}. ${mode === "request" ? "La campaña ya está publicada: Ritmya aprueba los cambios antes de que los vean los creadores." : "Todavía no está publicada: al guardar vuelve a revisión de Ritmya."}`} />
      {!mode ? (
        <Notice tone="warn" title="Esta campaña está cerrada">Ya no se puede cambiar.</Notice>
      ) : (
        <>
          {c.review_note && <div className="mb-6"><Notice tone="warn" title="Lo que te pide Ritmya">{c.review_note}</Notice></div>}
          {pending && (
            <div className="mb-6">
              <Notice tone="info" title={`Ya tienes cambios pendientes (enviados el ${formatDateTimeEs(pending.created_at)})`} action={<CancelChangeRequest id={pending.id} />}>
                {Object.keys(pending.changes as object).map((k) => FIELD_LABEL[k as ChangeField] ?? k).join(", ")}. Si envías otros, sustituyen a estos.
              </Notice>
            </div>
          )}
          <Panel>
            <OrgCampaignForm mode={mode} orgId={bundle.org.id} campaign={artistCampaignView(c, await campaignServicePct(c.id, bundle.org.service_pct))} balanceGrossCents={free.free + toOrgGross(bundle.org.credit_limit_cents, free.paidInPct)} hasCredit={bundle.org.credit_limit_cents > 0} paused={bundle.org.status !== "active"} canBudget={bundle.membership.role === "owner"} servicePrices={await getServicePrices().catch(() => undefined)} />
          </Panel>
        </>
      )}
    </>
  );
}
