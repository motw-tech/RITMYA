import { KpiTile, PageTitle } from "@/components/app/ui";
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
      <PageTitle title="Resumen" intro="Estado de la plataforma hoy." />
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
