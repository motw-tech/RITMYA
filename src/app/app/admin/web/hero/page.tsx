import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getDraftKeys, getHero, getHomeStats } from "@/lib/config";
import { HeroForm } from "./HeroForm";
import { StatsForm } from "../_shared/ContentForms";
import { History } from "../_shared/History";

export default async function Page() {
  await requireRole("admin");
  const [hero, stats, drafts] = await Promise.all([getHero("editor"), getHomeStats("editor"), getDraftKeys()]);
  return (
    <>
      <PageTitle title="1 · Hero" intro="Titular, frases, párrafo y botones de la portada." />
      <div className="space-y-6">
        <Card title="Textos y botones">
          <HeroForm initial={hero} hasDraft={drafts.has("public.hero")} version={drafts.version("public.hero")} />
          <History sectionKey="public.hero" />
        </Card>
        <Card title="Píldora de cifras (opcional)">
          <p className="help mb-3">Las cifras mayores que 0 salen encima del titular.</p>
          <StatsForm initial={stats} hasDraft={drafts.has("public.home_stats")} version={drafts.version("public.home_stats")} />
        </Card>
      </div>
    </>
  );
}
