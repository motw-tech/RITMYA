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
      <PageTitle title="Casos de éxito" intro="Casos reales de la página /casos." />
      <CasesForm initial={cases} hasDraft={drafts.has("public.cases")} version={drafts.version("public.cases")} />
      <History sectionKey="public.cases" />
    </>
  );
}
