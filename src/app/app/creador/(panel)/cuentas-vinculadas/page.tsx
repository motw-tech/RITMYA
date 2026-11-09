import { Banner, Notice } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getMyCreator } from "@/lib/creators";
import { ENABLED_PLATFORMS } from "@/lib/platforms";
import { scrapingEnabled } from "@/lib/scraping/apify";
import { isRejectedFinal, REJECTED_TEXT, SUSPENDED_TEXT } from "@/lib/creator/server";
import { LinkCard } from "./LinkCard";

export const metadata = { title: "Cuentas vinculadas" };

/** La verificación lee la bio con Apify: hasta 90 s (#39). */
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
      <Banner icon="link" title="Cuentas" highlight="vinculadas" subtitle="Demuestra que tus cuentas de TikTok, Instagram y YouTube son tuyas con un código en la bio. Una cuenta por red." />
      {suspended && <div className="mb-6">{rejectedFinal ? <Notice tone="danger" title="Tu perfil no ha sido aprobado">{REJECTED_TEXT}</Notice> : <Notice tone="danger" title="Tu perfil está suspendido">{SUSPENDED_TEXT}</Notice>}</div>}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {ENABLED_PLATFORMS.map((p) => (
          <LinkCard key={p.value} platform={p} account={accounts.find((a) => a.platform === p.value) ?? null} autoCheck={scrapingEnabled()} disabled={suspended} />
        ))}
      </div>
      <div className="mt-6">
        <Notice tone="info" title="¿Por qué vincular?">Para proponer tu precio y subir vídeos en una campaña necesitas vinculada la cuenta de esa red: solo pagamos vídeos publicados en cuentas demostradas como tuyas. Además, las views de tus cuentas vinculadas fijan tu precio sugerido.</Notice>
      </div>
    </>
  );
}
