import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getDraftKeys, getTheme } from "@/lib/config";
import { ThemeEditor } from "./ThemeEditor";
import { History } from "../_shared/History";

export default async function Page() {
  await requireRole("admin");
  const [theme, drafts] = await Promise.all([getTheme("editor"), getDraftKeys()]);
  return (
    <>
      <PageTitle
        title="Diseño"
        intro="Colores, logo y favicon de la web pública y de las pantallas de entrar y registro. Los paneles (admin, artistas y creadores) mantienen sus colores base, así que un color ilegible nunca deja inutilizable el editor; el logo y el nombre sí se usan en todas partes."
      />
      <ThemeEditor initial={theme} hasDraft={drafts.has("public.theme")} version={drafts.version("public.theme")} />
      <History sectionKey="public.theme" />
    </>
  );
}
