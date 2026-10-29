import Link from "next/link";
import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { NewCreatorForm } from "./NewCreatorForm";

export default async function NewCreatorPage() {
  await requireRole("admin");
  return (
    <>
      <PageTitle title="Nuevo creador" intro="Alta manual. El creador recibe un email para fijar su contraseña si marcas la invitación." actions={<Link href="/app/admin/creadores" className="btn-ghost">← Volver</Link>} />
      <NewCreatorForm scrapingEnabled={!!process.env.APIFY_TOKEN} />
    </>
  );
}
