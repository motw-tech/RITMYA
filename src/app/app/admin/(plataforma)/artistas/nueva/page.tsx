import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { NewOrgForm } from "../OrgForms";

export default async function NewOrganizationPage() {
  await requireRole("admin");
  return (
    <>
      <PageTitle title="Nueva organización" intro="Un artista, un sello, una distribuidora, un management o una marca. Después invitas a su equipo: cada persona entra con su propia cuenta." />
      <NewOrgForm />
    </>
  );
}
