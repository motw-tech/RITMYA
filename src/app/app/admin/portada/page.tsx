import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getHero, getShowcase } from "@/lib/config";
import { HeroForm } from "./HeroForm";
import { ShowcaseManager } from "./ShowcaseManager";

export default async function AdminPortada() {
  await requireRole("admin");
  const [hero, showcase] = await Promise.all([getHero(), getShowcase()]);
  return (
    <>
      <PageTitle title="Portada" intro="Lo primero que ve quien entra: el hero (titular, palabras que rotan, botones) y la presentación grande con el carrusel. Los vídeos del móvil tienen su propia pantalla." />
      <div className="space-y-6">
        <Card title="Hero">
          <HeroForm initial={hero} />
        </Card>
        <Card title="Presentación (sección blanca bajo el hero)">
          <ShowcaseManager initial={showcase} />
        </Card>
      </div>
    </>
  );
}
