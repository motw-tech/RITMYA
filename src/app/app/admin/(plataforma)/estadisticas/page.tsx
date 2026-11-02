import Link from "next/link";
import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { PrivateFileLink } from "../dinero/AdminMoneyForms";
import { StatsReviewForm } from "./StatsReviewForm";

const label = { pending: ["Pendiente", "bg-warn/15 text-warn"], reviewed: ["Revisado", "bg-ok/15 text-ok"], rejected: ["Rechazado", "bg-danger/15 text-danger"] } as const;

export default async function AdminStats({ searchParams }: { searchParams: Promise<{ estado?: string }> }) {
  await requireRole("admin");
  const { estado = "pending" } = await searchParams;
  const admin = createAdminClient();
  let q = admin.from("stats_uploads").select("*").order("created_at", { ascending: false }).limit(100);
  if (estado !== "all") q = q.eq("status", estado as "pending" | "reviewed" | "rejected");
  const [{ data: uploads }, { data: creators }] = await Promise.all([q, admin.from("creators").select("user_id, display_name, audience_country")]);
  const creator = (id: string) => creators?.find((c) => c.user_id === id);

  return (
    <>
      <PageTitle title="Estadísticas de creadores" intro="Grabaciones de Análisis de TikTok (últimos 30 días). Mira el vídeo, apunta sexo, edad y países, y marca como revisado: el creador lo verá en su panel y su precio se recalcula si cambias la audiencia." />
      <div className="mb-4 flex flex-wrap gap-2">
        {[["pending", "Pendientes"], ["reviewed", "Revisadas"], ["rejected", "Rechazadas"], ["all", "Todas"]].map(([k, l]) => (
          <Link key={k} href={`/app/admin/estadisticas?estado=${k}`} className={`badge ${estado === k ? "bg-brand text-white" : "bg-border text-foreground"}`}>{l}</Link>
        ))}
      </div>
      {uploads?.length ? (
        <div className="space-y-4">
          {uploads.map((u) => {
            const c = creator(u.creator_id);
            const [l, cls] = label[u.status];
            return (
              <Card key={u.id}>
                <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                  <Link href={`/app/admin/creadores/${u.creator_id}`} className="font-semibold text-brand hover:underline">{c?.display_name || u.creator_id.slice(0, 8)}</Link>
                  <span className={`badge ${cls}`}>{l}</span>
                  <span className="text-xs text-muted">· enviado el {new Date(u.created_at).toLocaleString("es-ES")}{u.note ? ` · "${u.note}"` : ""}</span>
                  <span className="ml-auto text-xs"><PrivateFileLink path={u.video_path} label="▶ Ver grabación" /></span>
                </div>
                <StatsReviewForm id={u.id} status={u.status} adminNote={u.admin_note ?? ""} audience={u.audience as never} audienceCountry={c?.audience_country ?? ""} />
              </Card>
            );
          })}
        </div>
      ) : (
        <Card><p className="text-sm text-muted">No hay grabaciones en este estado.</p></Card>
      )}
    </>
  );
}
