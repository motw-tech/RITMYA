import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { DEFAULT_STEPS, getHero, getShowcase, getSteps, getStories } from "@/lib/config";
import { HeroForm } from "./HeroForm";
import { ShowcaseManager } from "./ShowcaseManager";
import { StepsManager } from "./StepsManager";
import { StoriesManager } from "./StoriesManager";

export default async function AdminPortada() {
  await requireRole("admin");
  const [hero, showcase, steps, stories] = await Promise.all([getHero(), getShowcase(), getSteps(), getStories()]);
  return (
    <>
      <PageTitle title="Portada" intro="Lo primero que ve quien entra: el hero (titular, palabras que rotan, botones), la presentación grande con el carrusel, los pasos y las historias (resultados y reseñas). Los vídeos del móvil tienen su propia pantalla." />
      <div className="space-y-6">
        <Card title="Hero">
          <HeroForm initial={hero} />
        </Card>
        <Card title="Presentación (sección blanca bajo el hero)">
          <ShowcaseManager initial={showcase} />
        </Card>
        <Card title="Pasos (“Empieza a ganar en solo 3 pasos”)">
          <StepsManager initial={{ ...steps, earnings: { ...DEFAULT_STEPS.earnings, ...steps.earnings }, payment: { ...DEFAULT_STEPS.payment, ...steps.payment } }} />
        </Card>
        <Card title="Historias (carrusel de resultados y reseñas, tras los pasos)">
          <StoriesManager initial={stories} />
        </Card>
      </div>
    </>
  );
}
