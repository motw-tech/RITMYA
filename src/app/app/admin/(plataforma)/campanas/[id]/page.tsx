import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { CAMPAIGN_STATUS } from "@/lib/org-types";
import { applicationStatusOf, VIDEO_STATUS, videoPrice } from "@/lib/economics";
import { campaignBudget } from "@/lib/campaign-flow";
import { formatEur, formatMoney, formatNumber } from "@/lib/pricing";
import { primaryAccount } from "@/lib/creators";
import { olderThanDays } from "@/lib/admin-labels";
import { PrivateFileLink } from "../../dinero/AdminMoneyForms";
import { CampaignPerformance } from "@/components/app/CampaignPerformance";
import { PublicationPanel } from "@/components/app/PublicationPanel";
import { ApplicationDecision, DeleteCampaignButton, EditCampaignForm, ReleaseCommitmentAdmin, RemoveCreatorAdmin, StatusButtons, StrikeAdmin, VideoReview } from "../CampaignForms";
import { canRequestChanges } from "@/lib/campaign-rules";
import { todayMadrid } from "@/lib/creator/rules";
import { History } from "../../actividad/History";
import { must } from "@/lib/must";
import { fetchAll, inChunks } from "@/lib/paginate";
import type { CreatorAccount } from "@/lib/database.types";
import { formatDateTimeEs } from "@/lib/dates";
import { viewOnLabel } from "@/lib/platforms";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { hasPermission } from "@/lib/admin-permissions";

export default async function AdminCampaignDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ aviso?: string }> }) {
  const s = await requireRole("admin");
  // Sin «Gestionar campañas…» el admin solo consulta; la bolsa se cambia con «Mover dinero».
  const canManage = hasPermission(s.profile, "platform.manage");
  const canMoney = hasPermission(s.profile, "money.adjust");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { aviso } = await searchParams;
  const admin = createAdminClient();
  // Todas las filas (paginando, #auditoría I9): PostgREST corta a 1000 sin avisar. Desempate por id.
  const [cRes, apps, videos] = await Promise.all([
    admin.from("campaigns").select("*").eq("id", id).maybeSingle(),
    fetchAll((from, to) => admin.from("campaign_applications").select("*").eq("campaign_id", id).order("created_at").order("id").range(from, to)),
    fetchAll((from, to) => admin.from("campaign_videos").select("*").eq("campaign_id", id).order("created_at", { ascending: false }).order("id").range(from, to)),
  ]);
  const c = must(cRes, "campaña");
  if (!c) notFound();
  const creatorIds = [...new Set([...apps.map((a) => a.creator_id), ...videos.map((v) => v.creator_id)])];
  // Por lotes de 200 ids (#auditoría I8).
  const [creatorRows, accountRows] = await Promise.all([
    inChunks(creatorIds, (ids) => admin.from("creators").select("user_id, display_name, suggested_price_cents, price_cents, audience_country").in("user_id", ids)),
    inChunks(creatorIds, (ids) => admin.from("creator_accounts").select("*").in("creator_id", ids)),
  ]);
  // Solo el saldo de la organización de la campaña (no org_balances() de todas).
  const [budget, orgRes, balanceRes, flow] = await Promise.all([
    campaignBudget(c.id),
    admin.from("organizations").select("id, name, service_pct").eq("id", c.org_id).maybeSingle(),
    admin.rpc("org_balance", { p_org: c.org_id }),
    getCampaignFlow(),
  ]);
  const org = must(orgRes, "organización");
  const balance = Number(must(balanceRes, "saldo de la organización") ?? 0);
  const orgLocked = apps.some((a) => a.status === "accepted") || budget.spent_cents > 0 || budget.charges_cents > 0;
  // La lista de organizaciones (solo id y nombre) hace falta únicamente si la campaña aún puede cambiar de organización.
  const orgs = orgLocked ? [] : await fetchAll((from, to) => admin.from("organizations").select("id, name").order("name").order("id").range(from, to));
  const orgOptions = (orgLocked || !orgs.length ? (org ? [org] : []) : orgs).map((o) => ({ id: o.id, name: o.name, balance_cents: o.id === c.org_id ? balance : undefined }));
  const st = CAMPAIGN_STATUS[c.status];
  const creators = new Map(creatorRows.map((x) => [x.user_id, x]));
  const accByCreator = new Map<string, CreatorAccount[]>();
  for (const a of accountRows as CreatorAccount[]) accByCreator.set(a.creator_id, [...(accByCreator.get(a.creator_id) ?? []), a]);
  const appById = new Map(apps.map((a) => [a.id, a]));
  const appsWithVideo = new Set(videos.map((v) => v.application_id));
  const cr = (uid: string) => creators.get(uid);


  return (
    <>
      <PageTitle
        title={c.name}
        intro={`${org?.name ?? ""} · ${[c.artist_name, c.song_title].filter(Boolean).join(" – ")}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className={`badge ${st.light}`}>{st.label}</span>
            <Link href="/app/admin/campanas" className="btn-ghost">← Volver</Link>
          </div>
        }
      />

      {!canManage && <p role="status" className="mb-4 rounded-lg border border-border bg-surface px-4 py-3 text-sm text-muted">Solo puedes consultar: no tienes el permiso «Gestionar campañas, creadores y vinculaciones».</p>}
      {aviso && <p role="status" className="mb-6 rounded-[var(--radius-card)] border border-border bg-surface p-4 text-sm">{aviso.slice(0, 500)}</p>}
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {[
          ["Bolsa", c.budget_cents != null ? formatMoney(c.budget_cents) : "Sin tope"],
          ["Gastado (neto, vídeos aprobados)", formatMoney(budget.spent_cents)],
          ["Pendiente de aprobar", `${formatMoney(budget.pending_cents)} · ${budget.pending_videos} vídeo(s)`],
          ["Libre", budget.free_cents != null ? formatMoney(budget.free_cents) : "—"],
          ["Servicio a la organización", org ? `${Number(org.service_pct)} % por ingreso` : "—"],
        ].map(([l, v]) => (
          <div key={l} className="card py-4"><p className="text-xs uppercase tracking-wide text-muted">{l}</p><p className="mt-1 text-xl font-bold">{v}</p></div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr]">
        <div className="min-w-0 space-y-6">
          <Card title="Estado">
            <p className="mb-3 text-sm text-muted">{st.hint}{c.org_decided_at ? ` · decidido el ${formatDateTimeEs(c.org_decided_at)}` : ""}</p>
            {canManage && <StatusButtons id={c.id} status={c.status} />}
            {c.org_note && (
              <div className="mt-4 rounded-lg border border-border bg-background px-3 py-2 text-sm">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">Nota de la organización</p>
                <p className="mt-1 whitespace-pre-wrap">{c.org_note}</p>
              </div>
            )}
          </Card>

          <Card title={`Propuestas de creadores (${apps.length})`}>
            <p className="mb-3 text-xs text-muted">Cada creador propone su precio por vídeo. Tú o el equipo del artista aceptáis, contraofertáis o rechazáis. Al aceptar se fija el precio para todos sus vídeos.</p>
            {apps.length ? (
              <div className="divide-y divide-border">
                {apps.map((a) => {
                  const x = cr(a.creator_id);
                  const main = primaryAccount(accByCreator.get(a.creator_id) ?? []);
                  const price = a.agreed_cents ?? (a.status === "countered" ? a.counter_cents : a.proposed_cents) ?? 0;
                  const as = applicationStatusOf(a);
                  return (
                    <div key={a.id} className="py-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/app/admin/creadores/${a.creator_id}`} className="font-semibold text-brand hover:underline">{x?.display_name ?? "Creador"}</Link>
                        <span className={`badge ${as.light}`}>{as.label}</span>
                        <span className="text-xs text-muted">{main ? `@${main.handle} · ${formatNumber(main.median_views_30d)} views` : ""} · sugerido {formatEur(x?.suggested_price_cents ?? null)}</span>
                      </div>
                      <div className="mt-1 grid gap-x-4 gap-y-0.5 text-xs text-muted sm:grid-cols-4">
                        <span>Propone: <strong className="text-foreground">{formatEur(a.proposed_cents)}</strong></span>
                        {a.counter_cents != null && <span>Contraoferta: <strong className="text-foreground">{formatEur(a.counter_cents)}</strong>{a.counter_note ? ` (${a.counter_note})` : ""}</span>}
                        {a.agreed_cents != null && <span>Acordado: <strong className="text-ok">{formatEur(a.agreed_cents)}</strong></span>}
                        {price > 0 && <span>{formatMoney(price)} por vídeo, íntegro al creador y descontado de la bolsa</span>}
                      </div>
                      {a.message && <p className="mt-1 text-xs text-muted">«{a.message}»</p>}
                      {a.status === "accepted" && a.deadline_at && (
                        <p className={`mt-1 text-xs ${isPast(a.deadline_at) && !appsWithVideo.has(a.id) ? "font-semibold text-danger" : "text-muted"}`}>
                          Plazo del primer vídeo: {formatDateTimeEs(a.deadline_at)}{isPast(a.deadline_at) && !appsWithVideo.has(a.id) ? " · FUERA DE PLAZO" : ""}
                        </p>
                      )}
                      {(a.status === "removed" || a.status === "rejected") && a.counter_note && <p className="mt-1 text-xs text-danger">Motivo: {a.counter_note}</p>}
                      {canManage && <div className="mt-2 flex flex-wrap items-center gap-2">
                        <ApplicationDecision id={a.id} campaignId={c.id} status={a.status} />
                        {a.status === "accepted" && <RemoveCreatorAdmin id={a.id} campaignId={c.id} />}
                        {a.status === "accepted" && <StrikeAdmin creatorId={a.creator_id} campaignId={c.id} />}
                      </div>}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-muted">Nadie todavía. Los creadores ven la campaña cuando está aprobada o en marcha.</p>
            )}
          </Card>

          <Card title={`Vídeos (${videos.length})`}>
            {videos.length ? (
              <div className="divide-y divide-border">
                {videos.map((v) => {
                  const vs = VIDEO_STATUS[v.status];
                  const app = v.application_id ? appById.get(v.application_id) : undefined;
                  const price = videoPrice(v, app);
                  return (
                    <div key={v.id} className="py-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/app/admin/creadores/${v.creator_id}`} className="font-semibold text-brand hover:underline">{cr(v.creator_id)?.display_name ?? "Creador"}</Link>
                        <span className={`badge ${vs.light}`}>{vs.label}</span>
                        <span className="text-xs text-muted">{formatDateTimeEs(v.created_at)}</span>
                        {v.video_url && <a href={v.video_url} target="_blank" rel="noreferrer" className="text-xs text-brand hover:underline">{viewOnLabel(v.video_url)} ↗</a>}
                        {v.file_path && <span className="text-xs"><PrivateFileLink path={v.file_path} label="Ver archivo" /></span>}
                      </div>
                      {v.caption && <p className="mt-1 text-xs text-muted">«{v.caption}»</p>}
                      <p className="mt-1 text-xs text-muted">{price != null ? `${formatMoney(price)} al creador, de la bolsa` : "Sin propuesta aceptada en esta campaña: no se puede aprobar"}{v.org_comment ? ` · comentario: ${v.org_comment}` : ""}</p>
                      {canManage && <div className="mt-2"><VideoReview id={v.id} campaignId={c.id} status={v.status} priceLabel={price != null ? formatMoney(price) : undefined} creatorName={cr(v.creator_id)?.display_name ?? undefined} payOn={flow.pay_on} changesBlocked={canRequestChanges(v.status, c, todayMadrid()) ?? undefined} /></div>}
                      {/* Aprobado sin pagar ni verificar (abono al publicar): si no se va a publicar, se libera lo comprometido (#F2). */}
                      {canManage && v.status === "approved" && !v.earning_id && !v.payment_pending_at && v.publication_status !== "verified" && <div className="mt-2"><ReleaseCommitmentAdmin videoId={v.id} campaignId={c.id} priceLabel={price != null ? formatMoney(price) : undefined} /></div>}
                      <PublicationPanel v={v} by="admin" light readOnly={!canManage} />
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-muted">Ningún vídeo todavía.</p>
            )}
          </Card>
        </div>

        <div className="min-w-0 space-y-6">
          <Card title="Resultados">
            <CampaignPerformance videos={videos ?? []} names={Object.fromEntries([...creators.values()].map((x) => [x.user_id, x.display_name ?? "Creador"]))} light />
            {budget.bonus_reserved_cents || budget.bonus_charged_cents ? (
              <p className="mt-3 text-xs text-muted">Bonus: {formatMoney(budget.bonus_reserved_cents ?? 0)} reservados de la bolsa · {formatMoney(budget.bonus_charged_cents ?? 0)} ya cargados{budget.bonus_pool_cents != null ? ` · tope de bonus ${formatMoney(budget.bonus_pool_cents)}` : ""}.</p>
            ) : null}
          </Card>
          <Card title="Cómo se reparte el dinero">
            <ol className="list-decimal space-y-1.5 pl-5 text-sm">
              <li>La organización ingresa dinero. De cada ingreso se descuenta su <strong>% de servicio</strong> (se fija en su ficha) como movimiento aparte.</li>
              <li>Lo que queda es saldo para campañas. La <strong>bolsa</strong> de cada campaña va íntegra a creadores.</li>
              <li>Cada vídeo aprobado descuenta de la bolsa <strong>exactamente el precio acordado</strong> con ese creador.</li>
              <li>Al creador se le descuenta el <strong>% de gestión al retirar</strong> (Configuración → Parámetros), no por vídeo.</li>
            </ol>
          </Card>
          <Card title="Datos de la campaña">
            {!canManage && <p className="mb-3 text-sm text-muted">Solo puedes consultar los datos de la campaña.</p>}
            <EditCampaignForm campaign={c} orgs={orgOptions} orgLocked={orgLocked} spentCents={budget.spent_cents} budgetLocked={!canMoney} readOnly={!canManage} />
          </Card>
          <History type="campaign" id={c.id} />
          {/* Borrar exige «Organizaciones y equipos» (deleteCampaign): sin él no se enseña un botón que falla. */}
          {hasPermission(s.profile, "org.delete") && (
            <Card title="Zona peligrosa">
              <DeleteCampaignButton id={c.id} name={c.name} />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

/** ¿Ya ha pasado esa fecha? */
function isPast(iso: string) {
  return olderThanDays(iso, 0);
}
