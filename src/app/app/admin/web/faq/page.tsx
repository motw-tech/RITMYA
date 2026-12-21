import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getDraftKeys, getFaq } from "@/lib/config";
import { FaqForm } from "../_shared/ContentForms";
import { History } from "../_shared/History";
import { navLinksTo } from "../_shared/page-data";

export default async function Page() {
  await requireRole("admin");
  const [faq, drafts, links] = await Promise.all([getFaq("editor"), getDraftKeys(), navLinksTo("#faq")]);
  return (
    <>
      <PageTitle title="7 · Preguntas frecuentes" intro="Preguntas del final de la home." />
      <FaqForm initial={faq} hasDraft={drafts.has("public.faq")} version={drafts.version("public.faq")} navLinks={links} />
      <History sectionKey="public.faq" />
    </>
  );
}
