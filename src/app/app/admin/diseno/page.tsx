import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getTheme } from "@/lib/config";
import { ThemeEditor } from "./ThemeEditor";

export default async function AdminDiseno() {
  await requireRole("admin");
  const theme = await getTheme();
  return (
    <>
      <PageTitle title="Diseño" intro="Colores, logo y favicon de toda la web pública. Los cambios se aplican al guardar; el panel de admin no cambia." />
      <ThemeEditor initial={theme} />
    </>
  );
}
