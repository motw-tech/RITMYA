import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getDraftKeys, getPages } from "@/lib/config";
import { PagesForm, type PageInfo } from "./PagesForm";
import { History } from "../_shared/History";

const PAGES: PageInfo[] = [
  { slug: "home", name: "Home", path: "/", seoOnly: true },
  { slug: "creadores", name: "Para creadores", path: "/creadores" },
  { slug: "artistas", name: "Para artistas y sellos", path: "/artistas" },
  { slug: "como-funciona", name: "Cómo funciona", path: "/como-funciona" },
  { slug: "precios", name: "Precios", path: "/precios" },
  { slug: "casos", name: "Casos y sobre nosotros", path: "/casos" },
  { slug: "contacto", name: "Contacto", path: "/contacto" },
  { slug: "legal", name: "Legal", path: "/legal" },
];

export default async function Page() {
  await requireRole("admin");
  const [pages, drafts] = await Promise.all([getPages("editor"), getDraftKeys()]);
  return (
    <>
      <PageTitle
        title="Páginas"
        intro="Título y descripción para buscadores de cada página y la cabecera (texto pequeño, titular e introducción) de las páginas interiores. El resto de cada página se calcula con los porcentajes y precios de Parámetros para que nunca se contradigan."
      />
      <PagesForm initial={pages} hasDraft={drafts.has("public.pages")} version={drafts.version("public.pages")} pages={PAGES} />
      <History sectionKey="public.pages" />
    </>
  );
}
