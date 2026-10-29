import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getShowcase } from "@/lib/config";
import { ShowcaseManager } from "./ShowcaseManager";

export default async function Page() {
  await requireRole("admin");
  const showcase = await getShowcase();
  return (
    <>
      <PageTitle title="3 · Presentación" intro="La sección blanca bajo el hero: titular grande, carrusel de artistas, creadores, sellos y marcas, y la frase con botones de debajo." />
      <ShowcaseManager initial={showcase} />
    </>
  );
}
