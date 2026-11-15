import Link from "next/link";
import { Banner, Notice, Panel } from "@/components/app/creator/ui";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { getMyOrg } from "@/lib/orgs";
import { orgFreeBalance } from "@/lib/campaign-flow";
import { OrgCampaignForm } from "../CampaignForm";
import { toOrgGross } from "@/lib/economics";
import { getServicePrices } from "@/lib/config";

export default async function NewOrgCampaign() {
  const s = await requireRole("artist");
  const bundle = await getMyOrg(s);
  if (!bundle) {
    return (
      <>
        <Banner icon="campaigns" title="Nueva" highlight="campaña" />
        <Notice tone="warn" title="Tu cuenta no pertenece a ninguna organización">Escríbenos y te añadimos al equipo.</Notice>
      </>
    );
  }
  // Parámetros de precio para el ejemplo del CPM (redondeo, mínimo y máximo): sin ellos, los de por defecto.
  // Sin los parámetros de precios (CPM, rangos del creador): el artista no los ve, ni en el payload (auditoría 14/11/2026).
  const [free, servicePrices] = await Promise.all([orgFreeBalance(bundle.org.id), getServicePrices().catch(() => undefined)]);
  // En pausa no se pueden crear campañas (orgGuard): se avisa desde el principio y el formulario sale desactivado.
  // Cuenta sin aceptar (en revisión o rechazada): tampoco (createCampaignOrg lo rechaza).
  const notApproved = bundle.org.review_status !== "approved";
  const paused = bundle.org.status !== "active" || notApproved;
  return (
    <>
      <Link href="/app/artista/campanas" className="mb-4 inline-flex min-h-11 items-center gap-1 text-xs text-muted hover:text-foreground"><Icon name="arrow" size={14} className="rotate-180" /> Todas las campañas</Link>
      <Banner icon="campaigns" title="Nueva" highlight="campaña" subtitle={`Para ${bundle.org.name}. Cuéntanos el lanzamiento, el brief y el presupuesto; Ritmya la revisa y la publica para los creadores.`} />
      {paused && <div className="mb-6"><Notice tone="warn" title={`${bundle.org.name} está en pausa`}>Mientras esté en pausa no se pueden proponer campañas nuevas. Puedes preparar el lanzamiento y enviarla cuando Ritmya reactive la organización.</Notice></div>}
      {notApproved && <div className="mb-6"><Notice tone="info" title="Estamos revisando tu cuenta">Puedes preparar la campaña, pero no enviarla hasta que aceptemos la cuenta. Te avisamos por email.</Notice></div>}
      <Panel>
        <OrgCampaignForm mode="new" orgId={bundle.org.id} balanceGrossCents={toOrgGross(free + bundle.org.credit_limit_cents, bundle.org.service_pct)} hasCredit={bundle.org.credit_limit_cents > 0} paused={paused} canBudget={bundle.membership.role === "owner"} servicePrices={servicePrices} />
      </Panel>
    </>
  );
}
