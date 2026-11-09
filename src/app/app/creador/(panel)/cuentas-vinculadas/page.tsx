import { Banner, Notice } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getMyCreator } from "@/lib/creators";
import { ENABLED_PLATFORMS } from "@/lib/platforms";
import { isRejectedFinal, REJECTED_TEXT, SUSPENDED_TEXT } from "@/lib/creator/server";
import { LinkCard } from "./LinkCard";

export const metadata = { title: "Cuentas vinculadas" };

/** Conectar lee el perfil con Apify: hasta 90 s (#39). */
export const maxDuration = 90;

export default async function LinkedAccounts() {
  const s = await requireRole("creator");
  const bundle = await getMyCreator(s.userId);
  const accounts = bundle?.accounts ?? [];
  // Rechazo definitivo (D1-1): tampoco vincula cuentas (no puede reenviar el perfil).
  const rejectedFinal = isRejectedFinal(bundle?.creator);
  const suspended = bundle?.creator.review_status === "suspended" || rejectedFinal;
  return (
    <>
      <Banner icon="link" title="Cuentas" highlight="vinculadas" subtitle="Tu cuenta de TikTok: con ella participas en las campañas y calculamos lo que puedes cobrar." />
      {suspended && <div className="mb-6">{rejectedFinal ? <Notice tone="danger" title="Tu perfil no ha sido aprobado">{REJECTED_TEXT}</Notice> : <Notice tone="danger" title="Tu perfil está suspendido">{SUSPENDED_TEXT}</Notice>}</div>}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {ENABLED_PLATFORMS.map((p) => (
          <LinkCard key={p.value} platform={p} account={accounts.find((a) => a.platform === p.value) ?? null} disabled={suspended} />
        ))}
      </div>
    </>
  );
}
