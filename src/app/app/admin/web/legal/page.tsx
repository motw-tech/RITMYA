import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getDraftKeys, getLegal } from "@/lib/config";
import { LEGAL_DEFAULTS } from "@/lib/legal-defaults";
import { LegalForm } from "./LegalForm";
import { History } from "../_shared/History";

export default async function Page() {
  await requireRole("admin");
  const [legal, drafts] = await Promise.all([getLegal("editor"), getDraftKeys()]);
  return (
    <>
      <PageTitle title="Legal" intro="Aviso legal, privacidad, cookies y términos de /legal. Los porcentajes de comisión se leen de Parámetros." />
      <LegalForm initial={legal} hasDraft={drafts.has("public.legal")} version={drafts.version("public.legal")} defaults={LEGAL_DEFAULTS} />
      <History sectionKey="public.legal" />
    </>
  );
}
