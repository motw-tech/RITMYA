import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getCommissions, getPricingParams } from "@/lib/config";
import { CommissionsForm, PricingForm } from "./ParamsForms";

export default async function AdminParams() {
  await requireRole("admin");
  const [pricing, commissions] = await Promise.all([getPricingParams(), getCommissions()]);
  return (
    <>
      <PageTitle title="Precios y comisiones" intro="Reglas del marketplace. Cambian el precio sugerido a los creadores, la calculadora de la web y el reparto de cada campaña." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Precio sugerido por vídeo">
          <PricingForm initial={pricing} />
        </Card>
        <Card title="Comisiones y bolsas">
          <CommissionsForm initial={commissions} />
        </Card>
      </div>
    </>
  );
}
