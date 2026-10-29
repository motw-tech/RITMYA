import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { Card } from "@/components/app/ui";
import { getHero, getHomeStats } from "@/lib/config";
import { HeroForm } from "./HeroForm";
import { StatsForm } from "../_shared/ContentForms";

export default async function Page() {
  await requireRole("admin");
  const [hero, stats] = await Promise.all([getHero(), getHomeStats()]);
  return (
    <>
      <PageTitle title="1 · Hero" intro="Lo primero que se ve: titular, frases que rotan, párrafo y botones. Los vídeos del móvil se gestionan en el apartado 2." />
      <div className="space-y-6">
        <Card title="Textos y botones">
          <HeroForm initial={hero} />
        </Card>
        <Card title="Píldora de cifras (opcional)">
          <p className="help mb-3">Si pones números, encima del titular aparece “+N creadores ya se han unido” en lugar del texto pequeño. Con todo a 0 no se muestra.</p>
          <StatsForm initial={stats} />
        </Card>
      </div>
    </>
  );
}
