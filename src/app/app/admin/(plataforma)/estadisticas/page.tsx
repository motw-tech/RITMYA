import Link from "next/link";
import { Card, PageTitle } from "@/components/app/ui";
import { FilterPills, Pagination, pageRange, redirectPastEnd } from "@/components/app/Pagination";
import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { must, mustCount } from "@/lib/must";
import { statsStatusLabel } from "@/lib/admin-labels";
import { z } from "@/lib/validation";
import type { StatsStatus } from "@/lib/database.types";
import { PrivateFileLink } from "../dinero/AdminMoneyForms";
import { StatsReviewForm, type Audience } from "./StatsReviewForm";
import { formatDateEs, formatDateTimeEs } from "@/lib/dates";

const cls: Record<StatsStatus, string> = { pending: "bg-warn/15 text-warn", reviewed: "bg-ok/15 text-ok", rejected: "bg-danger/15 text-danger" };
const filters = z.object({
  estado: z.enum(["pending", "reviewed", "rejected", "all"]).catch("pending"),
  id: z.string().uuid().optional().catch(undefined),
  pagina: z.string().optional(),
});

const hasData = (a: Audience) => !!a && Object.values(a).some((v) => v != null && (typeof v !== "object" || Object.keys(v).length > 0));

export default async function AdminStats({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireRole("admin");
  const canManage = hasPermission(s.profile, "platform.manage");
  const f = filters.parse(await searchParams);
  const { page, from, to, size } = pageRange(f.pagina, 20);
  const admin = createAdminClient();
  // Pendientes: la más antigua primero (cola de trabajo); el resto, la más reciente primero.
  let q = admin.from("stats_uploads").select("*", { count: "exact" }).order("created_at", { ascending: !f.id && f.estado === "pending" }).range(from, to);
  if (f.id) q = q.eq("id", f.id);
  else if (f.estado !== "all") q = q.eq("status", f.estado);
  const res = await q;
  redirectPastEnd(res, { page, size, base: "/app/admin/estadisticas", params: { estado: f.estado, id: f.id } });
  const { rows: uploads, count } = mustCount(res, "estadísticas");
  // Solo los creadores de esta página (sin descargar la tabla entera) (#189).
  const ids = [...new Set(uploads.map((u) => u.creator_id))];
  const [creatorsRes, accountsRes, previousRes] = ids.length
    ? await Promise.all([
        admin.from("creators").select("user_id, display_name, audience_country").in("user_id", ids),
        admin.from("creator_accounts").select("creator_id, platform, median_views_30d, mean_views_30d, videos_30d").in("creator_id", ids).eq("platform", "tiktok"),
        admin.from("stats_uploads").select("id, creator_id, audience, reviewed_at").in("creator_id", ids).eq("status", "reviewed").order("reviewed_at", { ascending: false }).limit(200),
      ])
    : [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }];
  const creators = new Map((must(creatorsRes, "creadores") ?? []).map((c) => [c.user_id, c]));
  const tiktok = new Map((must(accountsRes, "cuentas") ?? []).map((a) => [a.creator_id, a]));
  const previous = must(previousRes, "revisiones anteriores") ?? [];
  const params = { estado: f.estado };

  return (
    <>
      <PageTitle title="Estadísticas de creadores" intro="Grabaciones de Análisis de TikTok (últimos 30 días). Las cifras llegan prerrellenadas con la última revisión y su cuenta: compáralas con el vídeo, corrige lo que cambie y marca como revisado." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <FilterPills base="/app/admin/estadisticas" params={params} name="estado" value={f.id ? "" : f.estado} options={[["pending", "Pendientes"], ["reviewed", "Revisadas"], ["rejected", "Rechazadas"], ["all", "Todas"]]} label="Estado de las grabaciones" />
        {f.id && <Link href={`/app/admin/estadisticas?estado=${f.estado}`} className="badge bg-brand-soft text-brand">Una grabación ✕<span className="sr-only"> (ver todas)</span></Link>}
      </div>
      {uploads.length ? (
        <div className="space-y-4">
          {uploads.map((u) => {
            const c = creators.get(u.creator_id);
            const acc = tiktok.get(u.creator_id);
            const own = u.audience as Audience;
            // Prerrelleno (#176): esta grabación si ya tiene datos; si no, la última revisión del creador y las views de su cuenta.
            const prev = previous.find((p) => p.creator_id === u.creator_id && p.id !== u.id);
            const fromAccount = acc?.mean_views_30d && acc.videos_30d ? Math.round(acc.mean_views_30d * acc.videos_30d) : undefined;
            const prefill: Audience = hasData(own) ? own : { ...((prev?.audience as Audience) ?? {}), ...(fromAccount ? { views_30d: fromAccount } : {}) };
            const prefillFrom = hasData(own) ? undefined : [prev ? `la revisión del ${formatDateEs(prev.reviewed_at ?? "")}` : "", fromAccount ? "las views de su cuenta (Apify)" : ""].filter(Boolean).join(" y ") || undefined;
            return (
              <Card key={u.id}>
                <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                  <Link href={`/app/admin/creadores/${u.creator_id}`} className="font-semibold text-brand hover:underline">{c?.display_name || u.creator_id.slice(0, 8)}</Link>
                  <span className={`badge ${cls[u.status]}`}>{statsStatusLabel[u.status]}</span>
                  <span className="text-xs text-muted">· enviado el {formatDateTimeEs(u.created_at)}{u.note ? ` · "${u.note}"` : ""}</span>
                  <span className="ml-auto text-xs"><PrivateFileLink path={u.video_path} label="▶ Ver grabación" /></span>
                </div>
                {!canManage && <p className="mb-2 text-sm text-muted">Solo puedes consultar: no tienes el permiso «Gestionar campañas, creadores y vinculaciones».</p>}
                <StatsReviewForm id={u.id} status={u.status} adminNote={u.admin_note ?? ""} audience={prefill} prefillFrom={prefillFrom} audienceCountry={c?.audience_country ?? ""} accountMedian={acc?.median_views_30d ?? null} hasTiktok={!!acc} period={{ start: u.period_start, end: u.period_end }} readOnly={!canManage} />
              </Card>
            );
          })}
        </div>
      ) : (
        <Card><p className="text-sm text-muted">No hay grabaciones en este estado.</p></Card>
      )}
      <Pagination base="/app/admin/estadisticas" params={params} page={page} size={size} total={count} shown={uploads.length} label="grabaciones" />
    </>
  );
}
