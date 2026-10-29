import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { DEFAULT_STEPS, getSteps } from "@/lib/config";
import { StepsManager } from "./StepsManager";

export default async function Page() {
  await requireRole("admin");
  const steps = await getSteps();
  return (
    <>
      <PageTitle title="4 · Pasos" intro="“Empieza a ganar en solo 3 pasos”: las tarjetas con el reloj, el slider de precio y el móvil con notificaciones de pago." />
      <StepsManager initial={{ ...steps, earnings: { ...DEFAULT_STEPS.earnings, ...steps.earnings }, payment: { ...DEFAULT_STEPS.payment, ...steps.payment } }} />
    </>
  );
}
