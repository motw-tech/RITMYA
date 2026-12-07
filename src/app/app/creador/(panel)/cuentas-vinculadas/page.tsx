import { Notice, PageTitle } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getMyCreator } from "@/lib/creators";
import { ENABLED_PLATFORMS } from "@/lib/platforms";
import { isRejectedFinal, REJECTED_TEXT, SUSPENDED_TEXT } from "@/lib/creator/server";
import { LinkCard } from "./LinkCard";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { manualReadBase, nextStatsRefresh, statsEveryText } from "@/lib/creator-stats";

export const metadata = { title: "Cuenta de TikTok" };

/** Conectar lee el perfil con Apify: hasta 90 s (#39). */
export const maxDuration = 90;

export default async function LinkedAccounts() {
  const s = await requireRole("creator");
  const bundle = await getMyCreator(s.userId);
  const accounts = bundle?.accounts ?? [];
  // Rechazo definitivo (D1-1): tampoco vincula cuentas (no puede reenviar el perfil).
  const rejectedFinal = isRejectedFinal(bundle?.creator);
  const suspended = bundle?.creator.review_status === "suspended" || rejectedFinal;
  // «Actualizar cifras» una vez cada stats_refresh_days días (C4): la fecha se calcula aquí, no en el navegador.
  const refreshDays = (await getCampaignFlow()).stats_refresh_days;
  return (
    <>
      <PageTitle title="Cuenta de TikTok" subtitle="Con ella participas en las campañas y calculamos lo que puedes cobrar." subtitleInApp />
      {suspended && <div className="mb-4">{rejectedFinal ? <Notice tone="danger" title="Tu perfil no ha sido aprobado">{REJECTED_TEXT}</Notice> : <Notice tone="danger" title="Tu perfil está suspendido">{SUSPENDED_TEXT}</Notice>}</div>}
      <div className={`grid grid-cols-1 gap-4 ${ENABLED_PLATFORMS.length > 1 ? "md:grid-cols-2" : "md:max-w-[560px]"}`}>
        {ENABLED_PLATFORMS.map((p) => (
          <LinkCard key={p.value} platform={p} account={accounts.find((a) => a.platform === p.value) ?? null} disabled={suspended} nextRefresh={nextStatsRefresh(manualReadBase(accounts.find((a) => a.platform === p.value), true), refreshDays)} every={statsEveryText(refreshDays)} />
        ))}
      </div>
    </>
  );
}
