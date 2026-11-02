import Link from "next/link";
import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";

const SECTIONS = [
  ["/app/admin/web/hero", "1 · Hero", "Titular, palabras que rotan, botones y el móvil."],
  ["/app/admin/web/videos", "2 · Vídeos del móvil", "Los vídeos que se ven dentro del teléfono del hero."],
  ["/app/admin/web/presentacion", "3 · Presentación", "«Viralizamos con los mejores creadores»: tarjetas y valoración."],
  ["/app/admin/web/pasos", "4 · Pasos", "«Empieza a ganar en 3 pasos»: reloj, ganancias y notificación."],
  ["/app/admin/web/historias", "5 · Historias", "Carrusel de resultados y reseñas."],
  ["/app/admin/web/testimonios", "6 · Testimonios", "Frases de creadores y artistas."],
  ["/app/admin/web/faq", "7 · Preguntas frecuentes", "Las preguntas del final de la home."],
  ["/app/admin/web/cierre", "8 · Cierre", "La banda final con el último botón."],
  ["/app/admin/web/menu", "Menú", "Enlaces del header y del footer."],
  ["/app/admin/web/casos", "Casos de éxito", "La página /casos."],
  ["/app/admin/web/diseno", "Diseño", "Colores, logo y favicon de toda la web."],
] as const;

export default async function WebAdminHome() {
  await requireRole("admin");
  return (
    <>
      <PageTitle title="Web" intro="Todo lo que se ve en viralizamos: la home sección por sección, el menú y el diseño. Los cambios se publican al guardar." actions={<a href="/" target="_blank" rel="noreferrer" className="btn-secondary">Ver la web ↗</a>} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {SECTIONS.map(([href, title, text]) => (
          <Link key={href} href={href} className="card transition hover:border-brand/60 hover:shadow-sm">
            <p className="font-semibold">{title}</p>
            <p className="mt-1 text-sm text-muted">{text}</p>
          </Link>
        ))}
      </div>
    </>
  );
}
