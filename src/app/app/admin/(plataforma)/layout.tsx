import { Shell } from "@/components/app/Shell";
import { requireRole } from "@/lib/auth";
import { getAdminCounts, inboxTotal } from "@/lib/admin-data";
import { eventsInReviewCount } from "@/lib/event-flow";

export default async function PlatformAdminLayout({ children }: { children: React.ReactNode }) {
  const s = await requireRole("admin");
  // Una sola consulta con todos los contadores (la misma que usa la bandeja). Si falla: «!» en lugar de 0 (#171, #263).
  const [c, eventsInReview] = await Promise.all([getAdminCounts(), eventsInReviewCount()]);
  const n = (v: number | undefined) => (c ? v ?? 0 : ("error" as const));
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
            { href: "/app/admin", label: "Bandeja", exact: true, badge: c ? inboxTotal(c, eventsInReview) : "error" },
            { href: "/app/admin/mensajes", label: "Mensajes", badge: n(c?.messages) },
          ],
        },
        {
          title: "Personas",
          items: [
            { href: "/app/admin/creadores", label: "Creadores", badge: n(c ? c.pending_creators + c.links : undefined) },
            { href: "/app/admin/artistas", label: "Artistas y sellos" },
          ],
        },
        {
          title: "Campañas y dinero",
          items: [
            { href: "/app/admin/campanas", label: "Campañas", badge: n(c ? c.applications + c.videos_submitted + c.campaigns_pending + c.campaigns_review + c.change_requests + (c.budget_requests ?? 0) + c.publications_review + c.overdue + (c.bonus_unmeasured ?? 0) : undefined) },
            { href: "/app/admin/eventos", label: "Eventos", badge: eventsInReview || undefined },
            { href: "/app/admin/dinero", label: "Cobros y movimientos", badge: n(c ? c.payouts_open + c.approvals + (c.payment_incidents ?? 0) : undefined) },
            { href: "/app/admin/contabilidad", label: "Contabilidad" },
            { href: "/app/admin/estadisticas", label: "Estadísticas de creadores", badge: n(c?.stats_pending) },
            { href: "/app/admin/ranking", label: "Ranking" },
          ],
        },
        {
          title: "Configuración",
          items: [
            { href: "/app/admin/parametros", label: "Precios y comisiones" },
            { href: "/app/admin/acceso", label: "Registro y acceso" },
            { href: "/app/admin/panel", label: "Textos del panel y ayuda" },
            { href: "/app/admin/panel/artista", label: "Ayuda del panel del artista" },
            { href: "/app/admin/actividad", label: "Actividad" },
            { href: "/app/admin/equipo", label: "Admins y permisos" },
            { href: "/app/admin/cuenta", label: "Mi cuenta y seguridad" },
          ],
        },
      ]}
    >
      {children}
    </Shell>
  );
}
