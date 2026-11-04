import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getDraftKeys, getTestimonials } from "@/lib/config";
import { TestimonialsForm } from "../_shared/ContentForms";
import { History } from "../_shared/History";

export default async function Page() {
  await requireRole("admin");
  const [testimonials, drafts] = await Promise.all([getTestimonials("editor"), getDraftKeys()]);
  return (
    <>
      <PageTitle
        title="6 · Testimonios"
        intro="Frases de creadores y artistas en tarjetas, debajo de Historias. Usa Historias para resultados de campañas (con portada y cifras) y Testimonios para opiniones en texto. Sin testimonios la sección no se muestra."
      />
      <TestimonialsForm initial={testimonials} hasDraft={drafts.has("public.testimonials")} version={drafts.version("public.testimonials")} />
      <History sectionKey="public.testimonials" />
    </>
  );
}
