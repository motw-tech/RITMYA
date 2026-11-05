import { Shell } from "@/components/app/Shell";
import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";

export default async function WebAdminLayout({ children }: { children: React.ReactNode }) {
  const s = await requireRole("admin");
  // Guardar, subir y restaurar exigen «Cambiar parámetros» (config.edit): sin él se ve todo con los controles desactivados.
  const canEdit = hasPermission(s.profile, "config.edit");
  return (
    <Shell
      title="Web"
      email={s.email}
      switcher={[
        { label: "Plataforma", href: "/app/admin", active: false },
        { label: "Web", href: "/app/admin/web", active: true },
      ]}
      groups={[
        { title: "Web", items: [{ href: "/app/admin/web", label: "Resumen", exact: true }] },
        {
          title: "Home (en orden)",
          items: [
            { href: "/app/admin/web/hero", label: "1 · Hero" },
            { href: "/app/admin/web/videos", label: "2 · Vídeos del móvil" },
            { href: "/app/admin/web/presentacion", label: "3 · Presentación" },
            { href: "/app/admin/web/pasos", label: "4 · Pasos" },
            { href: "/app/admin/web/historias", label: "5 · Historias" },
            { href: "/app/admin/web/testimonios", label: "6 · Testimonios" },
            { href: "/app/admin/web/faq", label: "7 · Preguntas frecuentes" },
            { href: "/app/admin/web/cierre", label: "8 · Cierre" },
          ],
        },
        {
          title: "Resto de la web",
          items: [
            { href: "/app/admin/web/paginas", label: "Páginas: cabeceras y SEO" },
            { href: "/app/admin/web/legal", label: "Legal" },
            { href: "/app/admin/web/menu", label: "Menú: header y footer" },
            { href: "/app/admin/web/casos", label: "Casos de éxito (/casos)" },
            { href: "/app/admin/web/diseno", label: "Diseño: colores y logo" },
          ],
        },
      ]}
    >
      {!canEdit && <p role="status" className="mb-4 rounded-lg border border-border bg-surface px-4 py-3 text-sm text-muted">Solo puedes consultar: no tienes el permiso «Cambiar parámetros».</p>}
      <fieldset disabled={!canEdit} className="contents">
        {children}
      </fieldset>
    </Shell>
  );
}
