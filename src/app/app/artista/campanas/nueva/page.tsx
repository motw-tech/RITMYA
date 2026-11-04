import Link from "next/link";
import { Banner, Notice, Panel } from "@/components/app/creator/ui";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { getMyOrg } from "@/lib/orgs";
import { orgFreeBalance } from "@/lib/campaign-flow";
import { formatMoney } from "@/lib/pricing";
import { OrgCampaignForm } from "../CampaignForm";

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
  const free = await orgFreeBalance(bundle.org.id);
  return (
    <>
      <Link href="/app/artista/campanas" className="mb-4 inline-flex min-h-11 items-center gap-1 text-xs text-white/60 hover:text-white"><Icon name="arrow" size={14} className="rotate-180" /> Todas las campañas</Link>
      <Banner icon="campaigns" title="Nueva" highlight="campaña" subtitle={`Para ${bundle.org.name}. Cuéntanos el lanzamiento, el brief y la bolsa; Viralizamos la revisa y la publica para los creadores.`} />
      <div className="mb-6"><Notice tone="info" title={`Saldo libre: ${formatMoney(Math.max(free, 0))}`}>Lo que te queda después de reservar lo que aún pueden gastar tus campañas abiertas. Los vídeos solo se aprueban con saldo: si la bolsa lo supera, añade saldo antes de que lleguen.{bundle.org.credit_limit_cents > 0 ? ` Además tienes ${formatMoney(bundle.org.credit_limit_cents)} de crédito permitido.` : ""}</Notice></div>
      <Panel>
        <OrgCampaignForm mode="new" orgId={bundle.org.id} freeBalanceCents={free} creditCents={bundle.org.credit_limit_cents} />
      </Panel>
    </>
  );
}
