import Link from "next/link";
import { Card, KpiTile, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { systemHealth } from "@/lib/health";

export default async function AdminHome() {
  await requireRole("admin");
  const admin = createAdminClient();
  const health = await systemHealth();
  const [total, pending, approved, artists, verified] = await Promise.all([
    admin.from("creators").select("user_id", { count: "exact", head: true }),
    admin.from("creators").select("user_id", { count: "exact", head: true }).eq("review_status", "pending"),
    admin.from("creators").select("user_id", { count: "exact", head: true }).eq("review_status", "approved"),
    admin.from("artists").select("user_id", { count: "exact", head: true }),
    admin.from("creators").select("user_id", { count: "exact", head: true }).eq("metrics_verified", true),
  ]);
  return (
    <>
      <PageTitle title="Resumen" intro="Estado del marketplace hoy." />
      <div className={`mb-6 rounded-[var(--radius-card)] border p-5 ${health.every((h) => h.ok) ? "border-ok/30 bg-ok/5" : "border-warn/40 bg-warn/5"}`}>
        <p className="font-semibold">{health.every((h) => h.ok) ? "Sistema: todo configurado" : "Configuración pendiente"}</p>
        <ul className="mt-2 grid gap-1.5 text-sm sm:grid-cols-2">
          {health.map((h) => (
            <li key={h.label} className="flex items-start gap-2">
              <span className={`mt-1 inline-block h-2.5 w-2.5 shrink-0 rounded-full ${h.ok ? "bg-ok" : "bg-danger"}`} aria-hidden />
              <span>
                <strong>{h.label}:</strong> <span className="text-muted">{h.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className="mb-6 grid gap-4 md:grid-cols-2">
        <Card title="Web">
          <p className="text-sm text-muted">Cada sección de la home tiene su propio apartado, numerado en el mismo orden en que aparece en la web.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/app/admin/web/hero" className="btn-secondary text-xs">1 · Hero</Link>
            <Link href="/app/admin/web/videos" className="btn-secondary text-xs">2 · Vídeos</Link>
            <Link href="/app/admin/web/presentacion" className="btn-secondary text-xs">3 · Presentación</Link>
            <Link href="/app/admin/web/pasos" className="btn-secondary text-xs">4 · Pasos</Link>
            <Link href="/app/admin/web/historias" className="btn-secondary text-xs">5 · Historias</Link>
            <Link href="/app/admin/web/testimonios" className="btn-secondary text-xs">6 · Testimonios</Link>
            <Link href="/app/admin/web/faq" className="btn-secondary text-xs">7 · FAQ</Link>
            <Link href="/app/admin/web/cierre" className="btn-secondary text-xs">8 · Cierre</Link>
            <Link href="/app/admin/web/menu" className="btn-secondary text-xs">Menú</Link>
            <Link href="/app/admin/web/diseno" className="btn-secondary text-xs">Diseño</Link>
            <Link href="/app/admin/web/mensajes" className="btn-secondary text-xs">Mensajes</Link>
          </div>
        </Card>
        <Card title="Marketplace">
          <p className="text-sm text-muted">Creadores, artistas y sellos, precios y comisiones.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/app/admin/creadores/nuevo" className="btn-primary text-xs">+ Nuevo creador</Link>
            <Link href="/app/admin/artistas/nuevo" className="btn-secondary text-xs">+ Nuevo artista</Link>
            <Link href="/app/admin/parametros" className="btn-secondary text-xs">Precios y comisiones</Link>
            <Link href="/app/admin/acceso" className="btn-secondary text-xs">Registro y acceso</Link>
            <Link href="/app/admin/dinero" className="btn-secondary text-xs">Cobros</Link>
            <Link href="/app/admin/estadisticas" className="btn-secondary text-xs">Estadísticas</Link>
            <Link href="/app/admin/panel" className="btn-secondary text-xs">Panel de creador</Link>
          </div>
        </Card>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <KpiTile label="Creadores registrados" value={String(total.count ?? 0)} />
        <KpiTile label="Pendientes de revisión" value={String(pending.count ?? 0)} />
        <KpiTile label="Aprobados" value={String(approved.count ?? 0)} />
        <KpiTile label="Con métricas verificadas" value={String(verified.count ?? 0)} />
        <KpiTile label="Artistas y sellos" value={String(artists.count ?? 0)} />
      </div>
    </>
  );
}
