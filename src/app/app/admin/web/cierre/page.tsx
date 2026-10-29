import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getClosing } from "@/lib/config";
import { ClosingForm } from "./ClosingForm";

export default async function Page() {
  await requireRole("admin");
  const closing = await getClosing();
  return (
    <>
      <PageTitle title="8 · Cierre" intro="La banda oscura final con el último llamamiento y sus botones." />
      <ClosingForm initial={closing} />
    </>
  );
}
