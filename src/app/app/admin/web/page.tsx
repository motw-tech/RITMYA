import Link from "next/link";
import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getDraftKeys, getLegal } from "@/lib/config";
import { CleanupButton } from "./_shared/CleanupButton";

const SECTIONS = [
  ["/app/admin/web/hero", "1 · Hero", "Titular, frases que rotan, botones y cifras.", "public.hero"],
  ["/app/admin/web/videos", "2 · Vídeos del móvil", "Los vídeos que se ven dentro del teléfono del hero.", "public.hero_videos"],
  ["/app/admin/web/presentacion", "3 · Presentación", "Titular grande y carrusel de artistas y creadores.", "public.showcase"],
  ["/app/admin/web/pasos", "4 · Pasos", "«Empieza a ganar en 3 pasos»: reloj, ganancias y notificación.", "public.steps"],
  ["/app/admin/web/historias", "5 · Historias", "Carrusel de resultados de campañas y reseñas.", "public.stories"],
  ["/app/admin/web/testimonios", "6 · Testimonios", "Opiniones de creadores y artistas.", "public.testimonials"],
  ["/app/admin/web/faq", "7 · Preguntas frecuentes", "Las preguntas del final de la home.", "public.faq"],
  ["/app/admin/web/cierre", "8 · Cierre", "La banda final con el último botón.", "public.closing"],
  ["/app/admin/web/paginas", "Páginas", "Cabecera y SEO de /creadores, /artistas, /precios, /como-funciona, /casos, /contacto y /legal.", "public.pages"],
  ["/app/admin/web/legal", "Legal", "Datos del titular, privacidad, cookies y términos.", "public.legal"],
  ["/app/admin/web/menu", "Menú", "Enlaces del header y del footer, email y teléfono.", "public.nav"],
  ["/app/admin/web/casos", "Casos de éxito", "Las fichas de la página /casos.", "public.cases"],
  ["/app/admin/web/diseno", "Diseño", "Colores, logo y favicon de la web pública.", "public.theme"],
] as const;

export default async function WebAdminHome() {
  await requireRole("admin");
  const [drafts, legal] = await Promise.all([getDraftKeys(), getLegal("editor")]);
  const legalPending = !legal.holder_name || !legal.holder_nif || !legal.holder_address;
  return (
    <>
      <PageTitle
        title="Web"
        intro="La home sección por sección, las cabeceras y el SEO de las páginas, los textos legales, el menú y el diseño. Puedes guardar un borrador y verlo en la web real con la vista previa antes de publicarlo; cada sección guarda su historial. Las cifras de precios y comisiones salen de Parámetros."
        actions={<a href="/" target="_blank" rel="noreferrer" className="btn-secondary">Ver la web ↗</a>}
      />
      {legalPending && (
        <p className="mb-4 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">
          Faltan los datos del titular en <Link href="/app/admin/web/legal" className="font-semibold underline">Legal</Link> (razón social, NIF o domicilio).
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {SECTIONS.map(([href, title, text, key]) => (
          <Link key={href} href={href} className="card transition hover:border-brand/60 hover:shadow-sm">
            <p className="font-semibold">
              {title}
              {drafts.has(key) && <span className="badge ml-2 bg-warn/15 text-warn">Borrador</span>}
            </p>
            <p className="mt-1 text-sm text-muted">{text}</p>
          </Link>
        ))}
      </div>
      <Card title="Archivos sin usar" className="mt-8">
        <p className="help mb-3">
          Al guardar se borran los archivos que una sección deja de usar. Aquí puedes borrar además las subidas que nunca se guardaron (más de 24 horas sin usarse en ninguna sección).
        </p>
        <CleanupButton />
      </Card>
    </>
  );
}
