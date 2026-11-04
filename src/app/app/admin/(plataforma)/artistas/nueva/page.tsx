import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getCommissions } from "@/lib/config";
import { NewOrgForm } from "../OrgForms";

export default async function NewOrganizationPage() {
  await requireRole("admin");
  // % de servicio por defecto: el configurado en Parámetros (#175). Si no se puede leer, la página de error lo dice.
  const { artist_pct } = await getCommissions();
  return (
    <>
      <PageTitle title="Nueva organización" intro="Un artista, un sello, una distribuidora, un management o una marca. Después invitas a su equipo: cada persona entra con su propia cuenta." />
      <NewOrgForm defaultServicePct={artist_pct} />
    </>
  );
}
