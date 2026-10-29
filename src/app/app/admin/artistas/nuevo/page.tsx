import Link from "next/link";
import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { NewArtistForm } from "./NewArtistForm";

export default async function NewArtistPage() {
  await requireRole("admin");
  return (
    <>
      <PageTitle title="Nuevo artista, manager, sello o marca" intro="Alta manual. Recibe un email para fijar su contraseña si marcas la invitación." actions={<Link href="/app/admin/artistas" className="btn-ghost">← Volver</Link>} />
      <NewArtistForm />
    </>
  );
}
