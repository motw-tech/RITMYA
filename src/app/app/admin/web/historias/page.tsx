import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getStories } from "@/lib/config";
import { StoriesManager } from "./StoriesManager";

export default async function Page() {
  await requireRole("admin");
  const stories = await getStories();
  return (
    <>
      <PageTitle title="5 · Historias" intro="El carrusel arrastrable de resultados de campañas y reseñas de creadores." />
      <StoriesManager initial={stories} />
    </>
  );
}
