import { Shell } from "@/components/app/Shell";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export default async function PlatformAdminLayout({ children }: { children: React.ReactNode }) {
  const s = await requireRole("admin");
  const admin = createAdminClient();
  const [{ count: pendingCreators }, { count: messages }, { count: payouts }, { count: stats }, { count: applications }, { count: links }] = await Promise.all([
    admin.from("creators").select("user_id", { count: "exact", head: true }).eq("review_status", "pending"),
    admin.from("contact_messages").select("id", { count: "exact", head: true }).eq("handled", false),
    admin.from("payouts").select("id", { count: "exact", head: true }).in("status", ["requested", "invoice_received"]),
    admin.from("stats_uploads").select("id", { count: "exact", head: true }).eq("status", "pending"),
    admin.from("campaign_applications").select("id", { count: "exact", head: true }).eq("status", "requested"),
    admin.from("creator_accounts").select("id", { count: "exact", head: true }).eq("link_status", "pending").not("link_code", "is", null),
  ]);
  const inbox = (pendingCreators ?? 0) + (messages ?? 0) + (payouts ?? 0) + (stats ?? 0) + (applications ?? 0) + (links ?? 0);
  return (
    <Shell
      title="Plataforma"
      email={s.email}
      switcher={[
        { label: "Plataforma", href: "/app/admin", active: true },
        { label: "Web", href: "/app/admin/web", active: false },
      ]}
      groups={[
        {
          title: "Hoy",
          items: [
            { href: "/app/admin", label: "Bandeja", exact: true, badge: inbox },
            { href: "/app/admin/mensajes", label: "Mensajes", badge: messages ?? 0 },
          ],
        },
        {
          title: "Personas",
          items: [
            { href: "/app/admin/creadores", label: "Creadores", badge: pendingCreators ?? 0 },
            { href: "/app/admin/artistas", label: "Artistas y sellos" },
          ],
        },
        {
          title: "Campañas y dinero",
          items: [
            { href: "/app/admin/campanas", label: "Campañas", badge: applications ?? 0 },
            { href: "/app/admin/dinero", label: "Cobros y movimientos", badge: payouts ?? 0 },
            { href: "/app/admin/estadisticas", label: "Estadísticas de creadores", badge: stats ?? 0 },
          ],
        },
        {
          title: "Configuración",
          items: [
            { href: "/app/admin/parametros", label: "Precios y comisiones" },
            { href: "/app/admin/acceso", label: "Registro y acceso" },
            { href: "/app/admin/panel", label: "Textos del panel y ayuda" },
            { href: "/app/admin/panel/artista", label: "Ayuda del panel del artista" },
            { href: "/app/admin/cuenta", label: "Mi cuenta y seguridad" },
          ],
        },
      ]}
    >
      {children}
    </Shell>
  );
}
