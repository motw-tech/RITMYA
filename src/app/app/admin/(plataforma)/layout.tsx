import { Shell } from "@/components/app/Shell";
import { requireRole } from "@/lib/auth";
import { getAdminCounts, inboxTotal } from "@/lib/admin-data";
import { eventsInReviewCount } from "@/lib/event-flow";
import { AdminTabs, type AdminTab } from "@/components/app/AdminTabs";
import { createAdminClient } from "@/lib/supabase/admin";

/** Ajustes (reunión del 07/11/2026): lo que antes eran siete entradas del menú, ahora pestañas de un solo apartado. */
const SETTINGS: AdminTab[] = [
  { href: "/app/admin/parametros", label: "Precios y comisiones" },
  { href: "/app/admin/acceso", label: "Registro y acceso" },
  { href: "/app/admin/panel", label: "Textos del panel" },
  { href: "/app/admin/panel/artista", label: "Ayuda del artista" },
  { href: "/app/admin/equipo", label: "Admins y permisos" },
  { href: "/app/admin/cuenta", label: "Mi cuenta" },
  { href: "/app/admin/actividad", label: "Actividad" },
  { href: "/app/admin/correos", label: "Correos" },
  { href: "/app/admin/notificaciones", label: "Notificaciones" },
];

export default async function PlatformAdminLayout({ children }: { children: React.ReactNode }) {
  const s = await requireRole("admin");
  // Una sola consulta con todos los contadores (la misma que usa la bandeja). Si falla: «!» en lugar de 0 (#171, #263).
  // Cuentas de artista por aceptar: salen en la bandeja (bajo Campañas) y cuentan en «Pendiente», como allí.
  const [c, eventsInReview, pendingOrgs] = await Promise.all([
    getAdminCounts(),
    eventsInReviewCount(),
    createAdminClient().from("organizations").select("id", { count: "exact", head: true }).eq("review_status", "pending").eq("status", "active").then((r) => (r.error ? 0 : r.count ?? 0)),
  ]);
  const n = (v: number | undefined) => (c ? v ?? 0 : ("error" as const));
  return (
    <Shell
      title="Plataforma"
      email={s.email}
      switcher={[
        { label: "Plataforma", href: "/app/admin", active: true },
        { label: "Web", href: "/app/admin/web", active: false },
      ]}
      nav={[
        { href: "/app/admin", label: "Bandeja", exact: true, icon: "inbox", match: ["/app/admin/mensajes"], badge: c ? inboxTotal(c, eventsInReview) + pendingOrgs : "error" },
        { href: "/app/admin/creadores", label: "Creadores", icon: "user", match: ["/app/admin/estadisticas", "/app/admin/captacion"], badge: n(c ? c.pending_creators + c.links + c.stats_pending : undefined) },
        { href: "/app/admin/artistas", label: "Artistas", icon: "mic", match: ["/app/admin/propuestas"], badge: pendingOrgs },
        { href: "/app/admin/campanas", label: "Campañas", icon: "campaigns", badge: n(c ? c.applications + c.videos_submitted + c.campaigns_pending + c.campaigns_review + c.change_requests + (c.budget_requests ?? 0) + c.publications_review + c.overdue + (c.bonus_unmeasured ?? 0) : undefined) },
        { href: "/app/admin/dinero", label: "Dinero", icon: "money", match: ["/app/admin/contabilidad"], badge: n(c ? c.payouts_open + c.approvals + (c.payment_incidents ?? 0) : undefined) },
        { href: "/app/admin/tareas", label: "Tareas", icon: "check" },
        { href: "/app/admin/parametros", label: "Ajustes", icon: "settings", match: SETTINGS.map((t) => t.href) },
      ]}
      tabs={
        <AdminTabs
          sets={[
            [
              { href: "/app/admin", label: "Pendiente", badge: c ? inboxTotal(c, eventsInReview) + pendingOrgs : "error" },
              { href: "/app/admin/mensajes", label: "Mensajes", badge: n(c?.messages) },
            ],
            [
              { href: "/app/admin/creadores", label: "Creadores" },
              { href: "/app/admin/estadisticas", label: "Estadísticas por revisar", badge: n(c?.stats_pending) },
              { href: "/app/admin/captacion", label: "Captación" },
            ],
            [
              { href: "/app/admin/artistas", label: "Organizaciones" },
              { href: "/app/admin/propuestas", label: "Propuestas comerciales" },
            ],
            [
              { href: "/app/admin/dinero", label: "Cobros", badge: n(c ? c.payouts_open + c.approvals + (c.payment_incidents ?? 0) : undefined) },
              { href: "/app/admin/dinero/movimientos", label: "Movimientos" },
              { href: "/app/admin/dinero/facturas", label: "Facturas" },
              { href: "/app/admin/contabilidad", label: "Contabilidad" },
            ],
            SETTINGS,
          ]}
        />
      }
    >
      {children}
    </Shell>
  );
}
