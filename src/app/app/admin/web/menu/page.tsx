import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getNav } from "@/lib/config";
import { NavForm } from "./NavForm";

export default async function Page() {
  await requireRole("admin");
  const nav = await getNav();
  return (
    <>
      <PageTitle title="Menú (header y footer)" intro="Los enlaces de arriba y de abajo de la web pública. Los del header saltan a las secciones de la home, como en la referencia." />
      <NavForm initial={nav} />
    </>
  );
}
