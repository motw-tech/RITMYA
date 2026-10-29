import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getTestimonials } from "@/lib/config";
import { TestimonialsForm } from "../_shared/ContentForms";

export default async function Page() {
  await requireRole("admin");
  const testimonials = await getTestimonials();
  return (
    <>
      <PageTitle title="6 · Testimonios" intro="Frases de creadores y artistas en tarjetas. Si no hay ninguno, la sección no se muestra." />
      <TestimonialsForm initial={testimonials} />
    </>
  );
}
