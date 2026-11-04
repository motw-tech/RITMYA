import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { readMoneyConfig } from "@/lib/config";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { CommissionsForm, PricingForm, RecomputePanel } from "./ParamsForms";
import { CampaignFlowForm } from "./CampaignFlowForm";
import { configVersion } from "@/lib/config-write";
import { formatDateTimeEs } from "@/lib/dates";

export default async function AdminParams() {
  await requireRole("admin");
  // Si no se puede leer la configuración, se dice y no se enseña ningún formulario con valores por defecto (#174).
  const [cfg, flow, flowVersion] = await Promise.all([readMoneyConfig(), getCampaignFlow(), configVersion("campaigns").catch(() => undefined)]);
  if (!cfg.ok) {
    return (
      <>
        <PageTitle title="Precios y comisiones" />
        <div role="alert" className="card border-danger/40 text-sm">
          <p className="font-semibold text-danger">No se han podido leer los parámetros actuales.</p>
          <p className="mt-1 text-muted">Para no sustituirlos por los valores por defecto, no se puede guardar nada hasta que se lean bien. Recarga la página en un momento. Detalle: {cfg.error}</p>
        </div>
      </>
    );
  }
  return (
    <>
      <PageTitle title="Precios y comisiones" intro="Reglas del marketplace. Cambian el precio sugerido a los creadores, la calculadora de la web y el reparto de cada campaña. Cada cambio queda en Actividad con el valor anterior." />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="min-w-0 space-y-6">
          <Card title="Precio sugerido por vídeo">
            <PricingForm initial={cfg.pricing} version={cfg.pricingAt} />
            {cfg.pricingAt && <p className="help mt-3">Versión vigente: {formatDateTimeEs(cfg.pricingAt)}.</p>}
          </Card>
          <Card title="Recalcular los sugeridos existentes">
            <RecomputePanel />
          </Card>
        </div>
        <Card title="Comisiones y bolsas">
          <CommissionsForm initial={cfg.commissions} version={cfg.commissionsAt} />
          {cfg.commissionsAt && <p className="help mt-3">Versión vigente: {formatDateTimeEs(cfg.commissionsAt)}.</p>}
        </Card>
        <Card title="Vídeos: publicación y bonus">
          {flowVersion === undefined ? (
            <p role="alert" className="text-sm text-danger">No se ha podido leer la versión actual: recarga la página antes de cambiar el flujo.</p>
          ) : (
            <CampaignFlowForm initial={flow} version={flowVersion} apify={!!process.env.APIFY_TOKEN} />
          )}
        </Card>
      </div>
    </>
  );
}
