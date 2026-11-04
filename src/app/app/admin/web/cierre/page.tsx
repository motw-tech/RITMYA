import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getClosing, getDraftKeys } from "@/lib/config";
import { ClosingForm } from "./ClosingForm";
import { History } from "../_shared/History";

export default async function Page() {
  await requireRole("admin");
  const [closing, drafts] = await Promise.all([getClosing("editor"), getDraftKeys()]);
  return (
    <>
      <PageTitle title="8 · Cierre" intro="La banda oscura final con el último llamamiento y sus botones." />
      <ClosingForm initial={closing} hasDraft={drafts.has("public.closing")} version={drafts.version("public.closing")} />
      <History sectionKey="public.closing" />
    </>
  );
}
