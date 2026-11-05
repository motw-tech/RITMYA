import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getCommissions } from "@/lib/config";
import { hasPermission } from "@/lib/admin-permissions";
import { NewOrgForm } from "../OrgForms";

export default async function NewOrganizationPage() {
  const s = await requireRole("admin");
  // % de servicio por defecto: el configurado en Parámetros (#175). Si no se puede leer, la página de error lo dice.
  const { artist_pct } = await getCommissions();
  return (
    <>
      <PageTitle title="Nueva organización" intro="Un artista, un sello, una distribuidora, un management o una marca. Después invitas a su equipo: cada persona entra con su propia cuenta." />
      {hasPermission(s.profile, "platform.manage") ? <NewOrgForm defaultServicePct={artist_pct} canMoney={hasPermission(s.profile, "money.adjust")} canTeam={hasPermission(s.profile, "org.delete")} /> : <p role="status" className="mb-4 rounded-lg border border-border bg-surface px-4 py-3 text-sm text-muted">Solo puedes consultar: no tienes el permiso «Gestionar campañas, creadores y vinculaciones».</p>}
    </>
  );
}
