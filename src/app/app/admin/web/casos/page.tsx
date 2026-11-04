import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getCases, getDraftKeys } from "@/lib/config";
import { CasesForm } from "../_shared/ContentForms";
import { History } from "../_shared/History";

export default async function Page() {
  await requireRole("admin");
  const [cases, drafts] = await Promise.all([getCases("editor"), getDraftKeys()]);
  return (
    <>
      <PageTitle title="Casos de éxito" intro="Las fichas de la página /casos: artista, canción y resultados de cada campaña real. Con al menos un caso, /casos se indexa y aparece en el menú y el footer." />
      <CasesForm initial={cases} hasDraft={drafts.has("public.cases")} version={drafts.version("public.cases")} />
      <History sectionKey="public.cases" />
    </>
  );
}
