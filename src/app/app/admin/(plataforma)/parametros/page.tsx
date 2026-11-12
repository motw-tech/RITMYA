import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { readCreatorMinimum, readInvoiceIssuerConfig, readMoneyConfig, readServicePrices } from "@/lib/config";
import { readCampaignFlow } from "@/lib/campaign-settings";
import { CommissionsForm, PricingForm, RecomputePanel } from "./ParamsForms";
import { CampaignFlowForm } from "./CampaignFlowForm";
import { MinimumForm } from "./MinimumForm";
import { ServicesForm } from "./ServicesForm";
import { InvoiceIssuerForm } from "./InvoiceIssuerForm";
import { configVersion } from "@/lib/config-write";
import { formatDateTimeEs } from "@/lib/dates";

export default async function AdminParams() {
  const s = await requireRole("admin");
  // Guardar exige «Cambiar parámetros» (config.edit): sin él se ven los valores con los controles desactivados.
  const canEdit = hasPermission(s.profile, "config.edit");
  // Si no se puede leer la configuración, se dice y no se enseña ningún formulario con valores por defecto (#174).
  const [cfg, flow, flowVersion, minimum, services, issuer] = await Promise.all([readMoneyConfig(), readCampaignFlow(), configVersion("campaigns").catch(() => undefined), readCreatorMinimum(), readServicePrices(), readInvoiceIssuerConfig()]);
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
      {!canEdit && <p role="status" className="mb-4 rounded-lg border border-border bg-surface px-4 py-3 text-sm text-muted">Solo puedes consultar: no tienes el permiso «Cambiar parámetros».</p>}
      <fieldset disabled={!canEdit} className="contents">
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
        <Card title="Vídeos: publicación">
          {flowVersion === undefined || !flow.ok ? (
            <p role="alert" className="text-sm text-danger">No se ha podido leer el flujo actual: recarga la página antes de cambiarlo.</p>
          ) : (
            <CampaignFlowForm initial={flow.flow} version={flowVersion} apify={!!process.env.APIFY_TOKEN} />
          )}
        </Card>
        <Card title="Servicios de Ritmya (cuota fija por campaña)">
          {services.ok ? (
            <>
              <ServicesForm initial={services.prices} version={services.updatedAt} />
              {services.updatedAt && <p className="help mt-3">Versión vigente: {formatDateTimeEs(services.updatedAt)}.</p>}
            </>
          ) : (
            <p role="alert" className="text-sm text-danger">No se han podido leer los precios actuales: recarga la página antes de cambiarlos. Detalle: {services.error}</p>
          )}
        </Card>
        <Card title="Mínimo para entrar (creadores)">
          {minimum.ok ? (
            <>
              <MinimumForm initial={minimum.minimum} version={minimum.updatedAt} />
              {minimum.updatedAt && <p className="help mt-3">Versión vigente: {formatDateTimeEs(minimum.updatedAt)}.</p>}
            </>
          ) : (
            <p role="alert" className="text-sm text-danger">No se ha podido leer el mínimo actual: recarga la página antes de cambiarlo. Detalle: {minimum.error}</p>
          )}
        </Card>
        <Card title="Datos de facturación (emisor)">
          {issuer.ok ? (
            <>
              <InvoiceIssuerForm initial={issuer.issuer} version={issuer.updatedAt} />
              {issuer.updatedAt && <p className="help mt-3">Versión vigente: {formatDateTimeEs(issuer.updatedAt)}.</p>}
            </>
          ) : (
            <p role="alert" className="text-sm text-danger">No se han podido leer los datos actuales: recarga la página antes de cambiarlos. Detalle: {issuer.error}</p>
          )}
        </Card>
      </div>
      </fieldset>
    </>
  );
}
