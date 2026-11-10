import Link from "next/link";
import { Banner, Notice, Panel } from "@/components/app/creator/ui";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { getMyOrg } from "@/lib/orgs";
import { orgFreeBalance } from "@/lib/campaign-flow";
import { formatMoney } from "@/lib/pricing";
import { toOrgGross } from "@/lib/economics";
import { OrgCampaignForm } from "../CampaignForm";
import { getPricingParams, getServicePrices } from "@/lib/config";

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
  const [free, pricing, servicePrices] = await Promise.all([orgFreeBalance(bundle.org.id), getPricingParams().catch(() => undefined), getServicePrices().catch(() => undefined)]);
  // En pausa no se pueden crear campañas (orgGuard): se avisa desde el principio y el formulario sale desactivado.
  const paused = bundle.org.status !== "active";
  return (
    <>
      <Link href="/app/artista/campanas" className="mb-4 inline-flex min-h-11 items-center gap-1 text-xs text-muted hover:text-foreground"><Icon name="arrow" size={14} className="rotate-180" /> Todas las campañas</Link>
      <Banner icon="campaigns" title="Nueva" highlight="campaña" subtitle={`Para ${bundle.org.name}. Cuéntanos el lanzamiento, el brief y la bolsa; Ritmya la revisa y la publica para los creadores.`} />
      {paused && <div className="mb-6"><Notice tone="warn" title={`${bundle.org.name} está en pausa`}>Mientras esté en pausa no se pueden proponer campañas nuevas. Puedes preparar el lanzamiento y enviarla cuando Ritmya reactive la organización.</Notice></div>}
      <div className="mb-6"><Notice tone="info" title={`Saldo libre: ${formatMoney(Math.max(toOrgGross(free, bundle.org.service_pct), 0))}`}>Lo que te queda después de reservar lo que aún pueden gastar tus campañas abiertas. Los vídeos solo se aprueban con saldo: si la bolsa lo supera, añade saldo antes de que lleguen.{bundle.org.credit_limit_cents > 0 ? ` Además tienes ${formatMoney(toOrgGross(bundle.org.credit_limit_cents, bundle.org.service_pct))} de crédito permitido.` : ""}</Notice></div>
      <Panel>
        <OrgCampaignForm mode="new" orgId={bundle.org.id} servicePct={bundle.org.service_pct} freeBalanceCents={free} creditCents={bundle.org.credit_limit_cents} paused={paused} canBudget={bundle.membership.role === "owner"} pricing={pricing} servicePrices={servicePrices} />
      </Panel>
    </>
  );
}
