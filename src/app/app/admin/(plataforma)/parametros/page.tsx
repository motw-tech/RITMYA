import Link from "next/link";
import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { getInvoiceIssuer, readAppUpdateConfig, readCreatorMinimum, readInvoiceBankConfig, readMoneyConfig, readServicePrices } from "@/lib/config";
import { AppUpdateForm } from "./AppUpdateForm";
import { BankForm } from "./BankForm";
import { readCampaignFlow } from "@/lib/campaign-settings";
import { CommissionsForm, PricingForm, RecomputePanel, RemeasurePanel } from "./ParamsForms";
import { CampaignFlowForm } from "./CampaignFlowForm";
import { MinimumForm } from "./MinimumForm";
import { ServicesForm } from "./ServicesForm";
import { configVersion } from "@/lib/config-write";
import { formatDateTimeEs } from "@/lib/dates";

// «Volver a medir todas» (16/11/2026): cada tanda de cuentas de TikTok lee Chartex y puede tardar.
export const maxDuration = 300;

export default async function AdminParams() {
  const s = await requireRole("admin");
  // Guardar exige «Cambiar parámetros» (config.edit): sin él se ven los valores con los controles desactivados.
  const canEdit = hasPermission(s.profile, "config.edit");
  // Si no se puede leer la configuración, se dice y no se enseña ningún formulario con valores por defecto (#174).
  const [cfg, flow, flowVersion, minimum, services, issuer, bank, appUpdate] = await Promise.all([readMoneyConfig(), readCampaignFlow(), configVersion("campaigns").catch(() => undefined), readCreatorMinimum(), readServicePrices(), getInvoiceIssuer(), readInvoiceBankConfig(), readAppUpdateConfig()]);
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
      <PageTitle title="Precios y comisiones" intro="Reglas del marketplace: el sugerido de referencia de los creadores, la calculadora de la web, las comisiones y el reparto de cada campaña. El rango de precio de cada creador en las campañas sale de la tabla de tramos (views y formato), no de aquí. Cada cambio queda en Actividad con el valor anterior." />
      {!canEdit && <p role="status" className="mb-4 rounded-lg border border-border bg-surface px-4 py-3 text-sm text-muted">Solo puedes consultar: no tienes el permiso «Cambiar parámetros».</p>}
      <fieldset disabled={!canEdit} className="contents">
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="min-w-0 space-y-6">
          <Card title="Sugerido de referencia por vídeo">
            <PricingForm initial={cfg.pricing} version={cfg.pricingAt} />
            {cfg.pricingAt && <p className="help mt-3">Versión vigente: {formatDateTimeEs(cfg.pricingAt)}.</p>}
          </Card>
          <Card title="Recalcular los sugeridos existentes">
            <RecomputePanel />
          </Card>
          <Card title="Volver a medir las cuentas de TikTok">
            <RemeasurePanel />
          </Card>
        </div>
        <Card title="Comisiones y bolsa de premios">
          <CommissionsForm initial={cfg.commissions} version={cfg.commissionsAt} />
          {cfg.commissionsAt && <p className="help mt-3">Versión vigente: {formatDateTimeEs(cfg.commissionsAt)}.</p>}
        </Card>
        <Card title="Vídeos: publicación">
          {flowVersion === undefined || !flow.ok ? (
            <p role="alert" className="text-sm text-danger">No se ha podido leer el flujo actual: recarga la página antes de cambiarlo.</p>
          ) : (
            <CampaignFlowForm initial={flow.flow} version={flowVersion} readers={{ tiktok: !!process.env.CHARTEX_APP_ID?.trim() && !!process.env.CHARTEX_APP_TOKEN?.trim(), others: !!process.env.APIFY_TOKEN }} />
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
          {/* Una sola fuente: el titular del aviso legal. Se cambian en Admin → Web → Legal. */}
          <dl className="grid gap-1 text-sm sm:grid-cols-[9rem_1fr]">
            <dt className="text-muted">Razón social</dt><dd>{issuer.legal_name || "—"}</dd>
            <dt className="text-muted">NIF</dt><dd>{issuer.tax_id || "—"}</dd>
            <dt className="text-muted">Domicilio</dt><dd>{issuer.address || "—"}</dd>
            <dt className="text-muted">Email</dt><dd>{issuer.email || "—"}</dd>
          </dl>
          <p className="help mt-3">Son los datos del titular del aviso legal: se cambian en <Link href="/app/admin/web/legal" className="underline">Web → Legal</Link>. Las facturas se numeran 2026-R01, 2026-R02… con IVA del 21 %.</p>
          <h3 className="mb-2 mt-5 text-sm font-semibold">Datos bancarios (forma de pago)</h3>
          {bank.ok ? (
            <BankForm initial={bank.bank} version={bank.updatedAt} readOnly={!hasPermission(s.profile, "money.adjust")} />
          ) : (
            <p role="alert" className="text-sm text-danger">No se han podido leer los datos bancarios: recarga la página. Detalle: {bank.error}</p>
          )}
        </Card>
        <Card title="App: aviso de actualización">
          {appUpdate.ok ? (
            <AppUpdateForm initial={appUpdate.value.min_build} version={appUpdate.updatedAt} />
          ) : (
            <p role="alert" className="text-sm text-danger">No se ha podido leer: recarga la página. Detalle: {appUpdate.error}</p>
          )}
        </Card>
      </div>
      </fieldset>
    </>
  );
}
