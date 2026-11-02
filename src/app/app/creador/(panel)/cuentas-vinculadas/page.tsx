import { Banner, Notice } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getMyCreator } from "@/lib/creators";
import { PLATFORMS } from "@/lib/platforms";
import { LinkCard } from "./LinkCard";

export default async function LinkedAccounts() {
  const s = await requireRole("creator");
  const bundle = await getMyCreator(s.userId);
  const accounts = bundle?.accounts ?? [];
  return (
    <>
      <Banner icon="link" title="Cuentas" highlight="vinculadas" subtitle="Demuestra que las cuentas son tuyas con un código en la bio. De momento las campañas son en TikTok; el resto llegará pronto." />
      <div className="grid gap-4 md:grid-cols-2">
        {PLATFORMS.map((p) => (
          <LinkCard key={p.value} platform={p} account={accounts.find((a) => a.platform === p.value) ?? null} />
        ))}
      </div>
      <div className="mt-6">
        <Notice tone="info" title="¿Por qué vincular?">Solo pagamos vídeos publicados en cuentas verificadas como tuyas. Además, leemos tus views públicas para calcular tu precio sugerido.</Notice>
      </div>
    </>
  );
}
