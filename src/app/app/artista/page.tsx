import Link from "next/link";
import { redirect } from "next/navigation";
import { isAppRequest } from "@/lib/in-app";
import { memberCan } from "@/lib/campaign-rules";
import { Banner, EmptyState, LinkRow, Notice, Panel, SectionTitle, Tile } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getPanelContent } from "@/lib/config";
import { getMyOrg, pendingInvitations } from "@/lib/orgs";
import { must } from "@/lib/must";
import { CAMPAIGN_STATUS, orgTypeLabel } from "@/lib/org-types";
import { formatMoney } from "@/lib/pricing";
import { toOrgGross, toOrgPrice } from "@/lib/economics";
import { orgBalance } from "@/lib/campaign-flow";
import { ageEs } from "@/lib/dates";
import { createAdminClient } from "@/lib/supabase/admin";
import { inChunks } from "@/lib/paginate";
import type { CampaignStatus } from "@/lib/database.types";

/** Más de 24 h sin responder (reunión del 06/11/2026: el equipo del artista tiene 24 h para perfiles y vídeos). */
const REPLY_HOURS = 24;
function lateReply(since: string | null | undefined) {
  if (!since || Date.now() - new Date(since).getTime() < REPLY_HOURS * 3600 * 1000) return null;
  return <span className="ml-1 rounded-full bg-danger/15 px-1.5 py-0.5 text-[10px] font-semibold text-danger">más de {REPLY_HOURS} h</span>;
}

export default async function ArtistHome() {
  const s = await requireRole("artist");
  const [bundle, panel] = await Promise.all([getMyOrg(s), getPanelContent()]);
  // En la app no hay Inicio (especificación del 20/11/2026): se abre en Mis campañas. Sin organización se queda aquí,
  // que explica cómo vincular la cuenta.
  if (bundle && (await isAppRequest())) redirect("/app/artista/campanas");
  const first = (s.profile.full_name ?? "").trim().split(" ")[0];
  // Sin nombre, el saludo no deja una coma colgando (#253).
  const hello = first ? `Hola, ${first}` : "Hola";
  if (!bundle) {
    // Con una invitación pendiente, el layout ya la enseña arriba: basta con aceptarla.
    const invites = await pendingInvitations(s.userId);
    return (
      <>
        <Banner icon="home" title={hello} subtitle="Tu cuenta todavía no está asignada a ningún artista, sello o distribuidora." />
        {invites.length ? (
          <Notice tone="info" title="Tienes una invitación pendiente">Acepta la invitación de arriba y tendrás acceso al panel de {invites.length === 1 ? invites[0].orgName : "tu organización"}.</Notice>
        ) : (
          <Notice tone="warn" title="Falta vincular tu cuenta">
            {panel.support_email ? <>Escríbenos a <a href={`mailto:${panel.support_email}`} className="underline">{panel.support_email}</a></> : "Escríbenos"} y te añadimos al equipo de tu organización en un momento.
          </Notice>
        )}
      </>
    );
  }
  const { org } = bundle;
  // Importes como los ve el artista: con el % de servicio de su organización dentro (reunión del 06/11/2026).
  const money = (cents: number | null | undefined) => formatMoney(toOrgGross(cents, org.service_pct));
  // Precios por vídeo (propuestas, contraofertas): el del creador + el % de servicio (docs/precios-y-comisiones.md).
  const price = (cents: number | null | undefined) => formatMoney(toOrgPrice(cents, org.service_pct));
  // Solo lo necesario (#auditoría I6): PostgREST corta a 1000 filas, así que nada de «todas las campañas y todos sus
  // vídeos». Totales con count (head), listas de pendientes (más recientes primero) y «fuera de plazo» en SQL.
  // Auditoría 14/11/2026: campañas, propuestas y vídeos guardan importes en neto; el artista ya no los lee con su sesión
  // (RLS) sino aquí, en el servidor, y la campaña se valida contra su organización antes de pintar nada.
  const supabase = createAdminClient();
  const admin = createAdminClient();
  const LIST = 100;
  const head = { count: "exact" as const, head: true };
  const campCount = (status: CampaignStatus) => supabase.from("campaigns").select("id", head).eq("org_id", org.id).eq("status", status);
  const [recentQ, pendingQ, runningQ, approvedQ, inReviewQ, totalQ, balance, propsQ, countersQ, toReviewQ, changesQ, pubReviewQ, overdueQ] = await Promise.all([
    supabase.from("campaigns").select("id, name, status, artist_name, song_title").eq("org_id", org.id).neq("status", "draft").order("created_at", { ascending: false }).order("id").limit(6),
    supabase.from("campaigns").select("id, name", { count: "exact" }).eq("org_id", org.id).eq("status", "pending_approval").order("created_at", { ascending: false }).limit(LIST),
    campCount("active"),
    campCount("approved"),
    campCount("pending_review"),
    supabase.from("campaigns").select("id", head).eq("org_id", org.id).neq("status", "draft"),
    orgBalance(org.id),
    supabase.from("campaign_applications").select("id, campaign_id, creator_id, proposed_cents, created_at, campaigns!inner(org_id, name)", { count: "exact" }).eq("campaigns.org_id", org.id).eq("status", "requested").neq("campaigns.selection_mode", "ritmya").order("created_at", { ascending: false }).limit(LIST),
    supabase.from("campaign_applications").select("id, campaign_id, creator_id, counter_cents, decided_at, campaigns!inner(org_id, name)", { count: "exact" }).eq("campaigns.org_id", org.id).eq("status", "countered").order("decided_at", { ascending: false }).limit(LIST),
    supabase.from("campaign_videos").select("id, campaign_id, creator_id, created_at, campaigns!inner(org_id, name)", { count: "exact" }).eq("campaigns.org_id", org.id).eq("status", "submitted").neq("campaigns.review_mode", "ritmya").order("created_at", { ascending: false }).limit(LIST),
    supabase.from("campaign_videos").select("id, campaign_id, creator_id, decided_at, campaigns!inner(org_id, name)", { count: "exact" }).eq("campaigns.org_id", org.id).eq("status", "changes_requested").order("decided_at", { ascending: false }).limit(LIST),
    // Publicaciones que la verificación automática no pudo confirmar (#326): mismo criterio que el menú y la campaña.
    supabase.from("campaign_videos").select("id, campaign_id, creator_id, publication_submitted_at, campaigns!inner(org_id, name)", { count: "exact" }).eq("campaigns.org_id", org.id).eq("status", "approved").neq("campaigns.review_mode", "ritmya").eq("publication_status", "submitted").not("verification", "is", null).order("publication_submitted_at", { ascending: false }).limit(LIST),
    // Fuera de plazo: la regla común de SQL (application_overdue), igual que el admin y la tarea de plazos.
    admin.rpc("org_overdue_applications", { p_org: org.id, p_limit: LIST }),
  ]);
  // Una lectura que falla lanza (must, como en el panel del creador): no puede pasar por «no hay nada pendiente».
  const reads: [{ data: unknown; error: { message: string } | null }, string][] = [[recentQ, "campañas recientes"], [pendingQ, "campañas por aprobar"], [runningQ, "campañas en marcha"], [approvedQ, "campañas aprobadas"], [inReviewQ, "campañas en revisión"], [totalQ, "campañas"], [propsQ, "propuestas"], [countersQ, "contraofertas"], [toReviewQ, "vídeos por revisar"], [changesQ, "vídeos con cambios"], [pubReviewQ, "publicaciones por revisar"], [overdueQ, "fuera de plazo"]];
  for (const [q, ctx] of reads) must(q, ctx);
  const campaigns = recentQ.data ?? [];
  const pending = pendingQ.data ?? [];
  const props = propsQ.data ?? [];
  const counters = countersQ.data ?? [];
  const toReview = toReviewQ.data ?? [];
  const changes = changesQ.data ?? [];
  const pubReview = pubReviewQ.data ?? [];
  const overdue = overdueQ.data ?? [];
  const n = (q: { count: number | null }, rows: unknown[]) => q.count ?? rows.length;
  const nPending = n(pendingQ, pending);
  const nProps = n(propsQ, props);
  // Vídeos y publicaciones: solo cuentan para quien puede decidirlos (el responsable o un miembro con el permiso).
  const canVideos = memberCan(bundle.membership, "videos");
  const nToReview = canVideos ? n(toReviewQ, toReview) : 0;
  const nPubReview = canVideos ? n(pubReviewQ, pubReview) : 0;
  const nCounters = n(countersQ, counters);
  const nChanges = n(changesQ, changes);
  const creatorIds = [...props, ...counters, ...toReview, ...changes, ...pubReview, ...overdue].map((x) => x.creator_id);
  // Nombre de la campaña: viene con cada fila (campaigns!inner); los de «fuera de plazo» se piden aparte (a la vez que
  // los nombres de los creadores).
  const names = new Map<string, string>();
  for (const x of [...props, ...counters, ...toReview, ...changes, ...pubReview]) names.set(x.campaign_id, x.campaigns.name);
  const missing = overdue.map((a) => a.campaign_id).filter((id) => !names.has(id));
  const [creators, missingCampaigns] = await Promise.all([
    inChunks(creatorIds, (ids) => admin.from("creators").select("user_id, display_name").in("user_id", ids)),
    inChunks(missing, (ids) => admin.from("campaigns").select("id, name").in("id", ids)),
  ]);
  // Desde el 12/11/2026 el artista ve quién propone: nombre y @ (antes, «Un creador» hasta aceptar).
  const cname = (uid: string) => creators.find((x) => x.user_id === uid)?.display_name ?? "Creador";
  for (const c of missingCampaigns) names.set(c.id, c.name);
  const campName = (id: string) => names.get(id) ?? "Campaña";
  const todo = nPending + nProps + nToReview + nPubReview;
  const waiting = nCounters + nChanges;
  const pill = (cls: string, text: string) => <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${cls}`}>{text}</span>;
  return (
    <>
      <Banner icon="home" title={hello} subtitle={`Panel de ${org.name} (${orgTypeLabel(org.type).toLowerCase()}). Aquí propones y apruebas campañas, aceptas creadores y revisas sus vídeos.`} action={<Link href="/app/artista/campanas/nueva" className="btn-primary min-h-11">Nueva campaña</Link>} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile icon="bell" label="Te toca" value={todo} hint={todo ? "Pendientes de tu decisión" : "Nada pendiente"} tone={todo ? "warn" : undefined} />
        <Tile icon="campaigns" label="En marcha" value={runningQ.count ?? 0} hint={`${approvedQ.count ?? 0} aprobada${approvedQ.count === 1 ? "" : "s"} sin creadores aún · ${totalQ.count ?? 0} en total`} tone="brand" />
        <Tile icon="clock" label="Esperando al creador" value={waiting + overdue.length} hint={overdue.length ? `${overdue.length} fuera de plazo` : "Contraofertas y cambios pedidos"} tone={overdue.length ? "danger" : undefined} />
        <Tile icon="money" label="Saldo" value={money(balance)} hint="Ingresos − vídeos ± ajustes" tone={balance < 0 ? "danger" : undefined} />
      </div>
      <Panel className="mt-6">
        <SectionTitle icon="bell" aside={todo ? `${todo} pendientes` : undefined}>Hoy te toca</SectionTitle>
        {todo ? (
          <ul className="divide-y divide-border text-sm">
            {pending.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 py-3">
                {pill("bg-warn/15 text-warn", "Campaña")}
                <span className="min-w-[12rem] flex-1"><strong>{c.name}</strong> espera tu aprobación</span>
                <Link href={`/app/artista/campanas/${c.id}`} className="btn-primary min-h-11 text-xs">Revisar</Link>
              </li>
            ))}
            {props.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 py-3">
                {pill("bg-brand/15 text-brand", "Propuesta")}
                <span className="min-w-[12rem] flex-1"><strong>{cname(p.creator_id)}</strong> pide {price(p.proposed_cents)}/vídeo en {campName(p.campaign_id)} <span className="text-xs text-muted">· {ageEs(p.created_at)}</span>{lateReply(p.created_at)}</span>
                <Link href={`/app/artista/campanas/${p.campaign_id}?t=propuestas`} className="btn-secondary min-h-11 text-xs">Decidir</Link>
              </li>
            ))}
            {canVideos && toReview.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-3 py-3">
                {pill("bg-ok/15 text-ok", "Vídeo")}
                <span className="min-w-[12rem] flex-1"><strong>{cname(v.creator_id)}</strong> ha subido un vídeo en {campName(v.campaign_id)} <span className="text-xs text-muted">· {ageEs(v.created_at)}</span>{lateReply(v.created_at)}</span>
                <Link href={`/app/artista/campanas/${v.campaign_id}?t=videos`} className="btn-secondary min-h-11 text-xs">Revisar</Link>
              </li>
            ))}
            {canVideos && pubReview.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-3 py-3">
                {pill("bg-brand/15 text-brand", "Publicación")}
                <span className="min-w-[12rem] flex-1">Revisa a mano la publicación de <strong>{cname(v.creator_id)}</strong> en {campName(v.campaign_id)}{v.publication_submitted_at ? <span className="text-xs text-muted"> · {ageEs(v.publication_submitted_at)}</span> : null}</span>
                <Link href={`/app/artista/campanas/${v.campaign_id}?t=videos&estado=publicacion`} className="btn-secondary min-h-11 text-xs">Revisar</Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No tienes nada pendiente. Te avisamos cuando un creador proponga un precio o suba un vídeo.</p>
        )}
      </Panel>
      {(waiting > 0 || overdue.length > 0) && (
        <Panel className="mt-6">
          <SectionTitle icon="clock" aside={`${waiting + overdue.length}`}>Esperando al creador</SectionTitle>
          <ul className="divide-y divide-border text-sm">
            {overdue.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 py-3">
                {pill("bg-danger/15 text-danger", "Fuera de plazo")}
                <span className="min-w-0 flex-1"><strong>{cname(a.creator_id)}</strong> no ha entregado en {campName(a.campaign_id)}{a.deadline_at ? <span className="text-xs text-muted"> · venció {ageEs(a.deadline_at)}</span> : null}</span>
                <Link href={`/app/artista/campanas/${a.campaign_id}?t=creadores`} className="btn-secondary min-h-11 text-xs">Ver</Link>
              </li>
            ))}
            {counters.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 py-3">
                {pill("bg-brand/15 text-brand", "Contraoferta")}
                <span className="min-w-0 flex-1">Ofreciste {price(a.counter_cents)} a <strong>{cname(a.creator_id)}</strong> en {campName(a.campaign_id)}{a.decided_at ? <span className="text-xs text-muted"> · {ageEs(a.decided_at)}</span> : null}</span>
                <Link href={`/app/artista/campanas/${a.campaign_id}?t=propuestas`} className="btn-ghost min-h-11 text-xs">Ver</Link>
              </li>
            ))}
            {changes.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-3 py-3">
                {pill("bg-foreground/[0.07] text-foreground/80", "Cambios pedidos")}
                <span className="min-w-0 flex-1"><strong>{cname(v.creator_id)}</strong> aún no ha reenviado su vídeo de {campName(v.campaign_id)}{v.decided_at ? <span className="text-xs text-muted"> · {ageEs(v.decided_at)}</span> : null}</span>
                <Link href={`/app/artista/campanas/${v.campaign_id}?t=videos&estado=cambios`} className="btn-ghost min-h-11 text-xs">Ver</Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Panel>
          <SectionTitle icon="campaigns">Últimas campañas</SectionTitle>
          {campaigns.length ? (
            <ul className="divide-y divide-border text-sm">
              {campaigns.map((c) => (
                <li key={c.id}>
                  <Link href={`/app/artista/campanas/${c.id}`} className="flex min-h-11 items-center gap-3 py-3 hover:text-brand">
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{c.name}</span>
                      <span className="block truncate text-xs text-muted">{[c.artist_name, c.song_title].filter(Boolean).join(" – ") || "—"}</span>
                    </span>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${CAMPAIGN_STATUS[c.status].tone}`}>{CAMPAIGN_STATUS[c.status].label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon="campaigns" title="Todavía no hay campañas" text="Propón tu primera campaña: Ritmya la revisa y la publica para los creadores." action={<Link href="/app/artista/campanas/nueva" className="btn-primary min-h-11">Nueva campaña</Link>} />
          )}
          {(inReviewQ.count ?? 0) > 0 && <p className="mt-3 text-xs text-muted">{inReviewQ.count} campaña{(inReviewQ.count ?? 0) > 1 ? "s" : ""} en revisión por Ritmya.</p>}
        </Panel>
        <div className="space-y-3">
          <LinkRow href="/app/artista/campanas" icon="campaigns" title="Mis campañas" text="Todas, con su estado y sus creadores." />
          <LinkRow href="/app/artista/dinero" icon="money" title="Saldo y facturas" text="Movimientos con su motivo y facturas para descargar." />
          <LinkRow href="/app/artista/organizacion" icon="referrals" title="Datos y equipo" text="Quién entra al panel y datos de facturación." />
          <LinkRow href="/app/artista/ayuda" icon="help" title="Ayuda" text="Bolsa, comisiones, negociación, plazos y facturas." />
        </div>
      </div>
    </>
  );
}
