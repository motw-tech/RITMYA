import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getDraftKeys, getPricingParams, getSteps } from "@/lib/config";
import { formatEur } from "@/lib/format";
import { StepsManager } from "./StepsManager";
import { History } from "../_shared/History";
import { navLinksTo } from "../_shared/page-data";

export default async function Page() {
  await requireRole("admin");
  const [steps, drafts, links, pricing] = await Promise.all([getSteps("editor"), getDraftKeys(), navLinksTo("#como-funciona"), getPricingParams()]);
  const note = `media × ${formatEur(pricing.cpm_eur, pricing.cpm_eur % 1 ? 2 : 0)} por 1.000 views, redondeado a ${formatEur(pricing.round_to_eur)}, entre ${formatEur(pricing.min_eur)} y ${formatEur(pricing.max_eur)}`;
  return (
    <>
      <PageTitle title="4 · Pasos" intro="«Cómo funciona, paso a paso»: los pasos de la pestaña Influencers de la home (hasta 6). Los textos admiten {plazo_respuesta}, {plazo_publicar} y {plazo_revision} (horas de Parámetros), {plazo_cobro}, {comision_retirada} y {comision_banco}. La pestaña Artistas sale de los plazos de Parámetros." />
      <StepsManager initial={steps} hasDraft={drafts.has("public.steps")} version={drafts.version("public.steps")} navLinks={links} pricingNote={note} />
      <History sectionKey="public.steps" />
    </>
  );
}
