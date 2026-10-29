import Link from "next/link";
import { Card, KpiTile, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export default async function AdminHome() {
  await requireRole("admin");
  const admin = createAdminClient();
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
      <div className="mb-6 grid gap-4 md:grid-cols-2">
        <Card title="Web">
          <p className="text-sm text-muted">Portada, vídeos del móvil, contenido, diseño (colores y logo) y mensajes de contacto.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/app/admin/portada" className="btn-secondary text-xs">Portada</Link>
            <Link href="/app/admin/videos" className="btn-secondary text-xs">Vídeos del móvil</Link>
            <Link href="/app/admin/contenido" className="btn-secondary text-xs">Contenido</Link>
            <Link href="/app/admin/diseno" className="btn-secondary text-xs">Diseño</Link>
            <Link href="/app/admin/mensajes" className="btn-secondary text-xs">Mensajes</Link>
          </div>
        </Card>
        <Card title="Marketplace">
          <p className="text-sm text-muted">Creadores, artistas y sellos, precios y comisiones.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/app/admin/creadores/nuevo" className="btn-primary text-xs">+ Nuevo creador</Link>
            <Link href="/app/admin/artistas/nuevo" className="btn-secondary text-xs">+ Nuevo artista</Link>
            <Link href="/app/admin/parametros" className="btn-secondary text-xs">Precios y comisiones</Link>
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
