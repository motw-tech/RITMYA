import Link from "next/link";
import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { NewCampaignForm } from "../CampaignForms";
import { fetchAll } from "@/lib/paginate";
import { hasPermission } from "@/lib/admin-permissions";
import { getPricingParams } from "@/lib/config";
import { defaultFormatCpms } from "@/lib/campaign-formats";

export default async function NewCampaignPage({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const s = await requireRole("admin");
  if (!hasPermission(s.profile, "platform.manage")) {
    return (
      <>
        <PageTitle title="Nueva campaña" />
        <p role="status" className="mb-4 rounded-lg border border-border bg-surface px-4 py-3 text-sm text-muted">Solo puedes consultar: no tienes el permiso «Gestionar campañas, creadores y vinculaciones».</p>
      </>
    );
  }
  const { org } = await searchParams;
  const admin = createAdminClient();
  // Todas (por páginas): con más de 1000 organizaciones, las últimas no desaparecen del selector.
  const [orgs, pricing] = await Promise.all([fetchAll((a, b) => admin.from("organizations").select("id, name, service_pct").order("name").order("id").range(a, b)), getPricingParams()]);
  if (!orgs?.length) {
    return (
      <>
        <PageTitle title="Nueva campaña" />
        <div className="card max-w-xl text-sm">
          <p>Antes necesitas una organización (artista, sello o distribuidora) a la que asignar la campaña.</p>
          <Link href="/app/admin/artistas/nueva" className="btn-primary mt-3">Crear organización</Link>
        </div>
      </>
    );
  }
  return (
    <>
      <PageTitle title="Nueva campaña" intro="Rellena el brief tal y como lo verán el equipo del artista y los creadores. Si eliges «Enviar a la organización para que la apruebe», su equipo recibe un email para revisarla; como borrador, nadie la ve hasta que la envíes." />
      <NewCampaignForm orgs={orgs} orgId={org && orgs.some((o) => o.id === org) ? org : undefined} budgetLocked={!hasPermission(s.profile, "money.adjust")} formatDefaults={defaultFormatCpms(pricing)} />
    </>
  );
}
