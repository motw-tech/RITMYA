import { Shell } from "@/components/app/Shell";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const s = await requireRole("admin");
  const admin = createAdminClient();
  const [{ count: pendingCreators }, { count: messages }, { count: payouts }, { count: stats }] = await Promise.all([
    admin.from("creators").select("user_id", { count: "exact", head: true }).eq("review_status", "pending"),
    admin.from("contact_messages").select("id", { count: "exact", head: true }).eq("handled", false),
    admin.from("payouts").select("id", { count: "exact", head: true }).in("status", ["requested", "invoice_received"]),
    admin.from("stats_uploads").select("id", { count: "exact", head: true }).eq("status", "pending"),
  ]);
  return (
    <Shell
      title="Admin"
      email={s.email}
      groups={[
        {
          title: "Web · Home (en orden)",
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
          title: "Web · Resto",
          items: [
            { href: "/app/admin/web/menu", label: "Menú: header y footer" },
            { href: "/app/admin/web/casos", label: "Casos de éxito (/casos)" },
            { href: "/app/admin/web/diseno", label: "Diseño: colores y logo" },
            { href: "/app/admin/web/mensajes", label: "Mensajes de contacto", badge: messages ?? 0 },
          ],
        },
        {
          title: "Marketplace",
          items: [
            { href: "/app/admin", label: "Resumen", exact: true },
            { href: "/app/admin/creadores", label: "Creadores", badge: pendingCreators ?? 0 },
            { href: "/app/admin/artistas", label: "Artistas y sellos" },
            { href: "/app/admin/dinero", label: "Cobros y movimientos", badge: payouts ?? 0 },
            { href: "/app/admin/estadisticas", label: "Estadísticas (grabaciones)", badge: stats ?? 0 },
            { href: "/app/admin/parametros", label: "Precios y comisiones" },
            { href: "/app/admin/acceso", label: "Registro y acceso" },
            { href: "/app/admin/panel", label: "Panel de creador: textos y ayuda" },
          ],
        },
      ]}
    >
      {children}
    </Shell>
  );
}
