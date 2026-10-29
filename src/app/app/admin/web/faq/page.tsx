import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { DEFAULT_FAQ, getList, type FaqItem } from "@/lib/config";
import { FaqForm } from "../_shared/ContentForms";

export default async function Page() {
  await requireRole("admin");
  const faq = await getList<FaqItem>("public.faq");
  return (
    <>
      <PageTitle title="7 · Preguntas frecuentes" intro="Las preguntas del final de la home. La primera aparece abierta. Si no has guardado ninguna, se muestran estas por defecto." />
      <FaqForm initial={faq} defaults={DEFAULT_FAQ} />
    </>
  );
}
