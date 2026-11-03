import Link from "next/link";
import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { NewCampaignForm } from "../CampaignForms";
import { getCommissions } from "@/lib/config";

export default async function NewCampaignPage({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  await requireRole("admin");
  const { org } = await searchParams;
  const admin = createAdminClient();
  const [{ data: orgs }, com] = await Promise.all([admin.from("organizations").select("id, name").order("name"), getCommissions()]);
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
      <PageTitle title="Nueva campaña" intro="Rellena el brief tal y como lo verán el equipo del artista y los creadores. Con estado «Esperando aprobación» el equipo recibe un email para revisarla." />
      <NewCampaignForm orgs={orgs} orgId={org && orgs.some((o) => o.id === org) ? org : undefined} defaults={{ platform_pct: com.artist_pct, creator_pct: com.creator_pct }} />
    </>
  );
}
