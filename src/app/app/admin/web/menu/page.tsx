import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getCases, getDraftKeys, getFaq, getNav, getShowcase, getSteps, getStories } from "@/lib/config";
import { unavailableTargets } from "@/lib/site-nav";
import { NavForm } from "./NavForm";
import { History } from "../_shared/History";

export default async function Page() {
  await requireRole("admin");
  const [nav, drafts, showcase, steps, stories, faq, cases] = await Promise.all([getNav("editor"), getDraftKeys(), getShowcase(), getSteps(), getStories(), getFaq(), getCases()]);
  const off = unavailableTargets({ showcase, steps, stories, faq, cases });
  // Destinos del desplegable que ahora mismo no existen en la web publicada.
  const unavailable = [...off].map((t) => (t.startsWith("/") ? t : `/#${t}`));
  return (
    <>
      <PageTitle title="Menú (header y footer)" intro="Los enlaces de arriba y de abajo de la web pública y los datos de contacto. Los enlaces a secciones ocultas o vacías no se muestran hasta que tengan contenido." />
      <NavForm initial={nav} hasDraft={drafts.has("public.nav")} version={drafts.version("public.nav")} unavailable={unavailable} />
      <History sectionKey="public.nav" />
    </>
  );
}
