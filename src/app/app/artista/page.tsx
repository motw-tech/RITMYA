import Link from "next/link";
import { Banner, EmptyState, LinkRow, Notice, Panel, SectionTitle, Tile } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getPanelContent } from "@/lib/config";
import { getMyOrg, getOrgCampaigns } from "@/lib/orgs";
import { CAMPAIGN_STATUS, orgTypeLabel } from "@/lib/org-types";
import { formatMoney } from "@/lib/pricing";
import { orgBalance } from "@/lib/campaign-flow";
import { isOverdue } from "@/lib/campaign-rules";
import { ageEs } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export default async function ArtistHome() {
  const s = await requireRole("artist");
  const [bundle, panel] = await Promise.all([getMyOrg(s), getPanelContent()]);
  const first = (s.profile.full_name ?? "").trim().split(" ")[0];
  // Sin nombre, el saludo no deja una coma colgando (#253).
  const hello = first ? `Hola, ${first}` : "Hola";
  if (!bundle) {
    return (
      <>
        <Banner icon="home" title={hello} subtitle="Tu cuenta todavía no está asignada a ningún artista, sello o distribuidora." />
        <Notice tone="warn" title="Falta vincular tu cuenta">Escríbenos a {panel.support_email} y te añadimos al equipo de tu organización en un momento.</Notice>
      </>
    );
  }
  const { org } = bundle;
  const [campaigns, balance] = await Promise.all([getOrgCampaigns(org.id), orgBalance(org.id)]);
  const pending = campaigns.filter((c) => c.status === "pending_approval");
  const inReview = campaigns.filter((c) => c.status === "pending_review");
  const running = campaigns.filter((c) => c.status === "active");
  const approvedOnly = campaigns.filter((c) => c.status === "approved");
  const ids = campaigns.map((c) => c.id);
  const supabase = await createClient();
  type AppRow = { id: string; campaign_id: string; creator_id: string; proposed_cents: number | null; counter_cents: number | null; status: string; deadline_at: string | null; created_at: string; decided_at: string | null };
  type VidRow = { id: string; campaign_id: string; creator_id: string; application_id: string | null; status: string; created_at: string; decided_at: string | null; publication_status: string | null; publication_submitted_at: string | null; verification: unknown };
  const [{ data: apps }, { data: vids }] = ids.length
    ? await Promise.all([
        supabase.from("campaign_applications").select("id, campaign_id, creator_id, proposed_cents, counter_cents, status, deadline_at, created_at, decided_at").in("campaign_id", ids).in("status", ["requested", "countered", "accepted"]).order("created_at"),
        // Solo columnas ligeras y los estados que cuentan (los rechazados no cuentan para el plazo).
        supabase.from("campaign_videos").select("id, campaign_id, creator_id, application_id, status, created_at, decided_at, publication_status, publication_submitted_at, verification").in("campaign_id", ids).in("status", ["submitted", "changes_requested", "approved"]).order("created_at"),
      ])
    : [{ data: [] as AppRow[] }, { data: [] as VidRow[] }];
  const props = (apps ?? []).filter((a) => a.status === "requested");
  const counters = (apps ?? []).filter((a) => a.status === "countered");
  const toReview = (vids ?? []).filter((v) => v.status === "submitted");
  const changes = (vids ?? []).filter((v) => v.status === "changes_requested");
  // Publicaciones que la verificación automática no pudo confirmar (#326): mismo criterio que el menú y la campaña.
  const pubReview = (vids ?? []).filter((v) => v.status === "approved" && v.publication_status === "submitted" && v.verification != null);
  const overdue = (apps ?? []).filter((a) => a.status === "accepted" && isOverdue(a, (vids ?? []).filter((v) => v.application_id === a.id), undefined, campaigns.find((c) => c.id === a.campaign_id)?.status));
  const creatorIds = [...new Set([...(apps ?? []).map((p) => p.creator_id), ...(vids ?? []).map((v) => v.creator_id)])];
  const { data: creators } = creatorIds.length ? await createAdminClient().from("creators").select("user_id, display_name").in("user_id", creatorIds) : { data: [] as { user_id: string; display_name: string | null }[] };
  const cname = (uid: string) => creators?.find((x) => x.user_id === uid)?.display_name ?? "Creador";
  const campName = (id: string) => campaigns.find((c) => c.id === id)?.name ?? "Campaña";
  const todo = pending.length + props.length + toReview.length + pubReview.length;
  const waiting = counters.length + changes.length;
  const pill = (cls: string, text: string) => <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${cls}`}>{text}</span>;
  return (
    <>
      <Banner icon="home" title={hello} subtitle={`Panel de ${org.name} (${orgTypeLabel(org.type).toLowerCase()}). Aquí propones y apruebas campañas, aceptas creadores y revisas sus vídeos.`} action={<Link href="/app/artista/campanas/nueva" className="btn-primary min-h-11">Nueva campaña</Link>} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile icon="bell" label="Te toca" value={todo} hint={todo ? "Pendientes de tu decisión" : "Nada pendiente"} tone={todo ? "warn" : undefined} />
        <Tile icon="campaigns" label="En marcha" value={running.length} hint={`${approvedOnly.length} aprobada${approvedOnly.length === 1 ? "" : "s"} sin creadores aún · ${campaigns.length} en total`} tone="brand" />
        <Tile icon="clock" label="Esperando al creador" value={waiting + overdue.length} hint={overdue.length ? `${overdue.length} fuera de plazo` : "Contraofertas y cambios pedidos"} tone={overdue.length ? "danger" : undefined} />
        <Tile icon="money" label="Saldo" value={formatMoney(balance)} hint="Ingresos − servicio − vídeos ± ajustes" tone={balance < 0 ? "danger" : undefined} />
      </div>
      <Panel className="mt-6">
        <SectionTitle icon="bell" aside={todo ? `${todo} pendientes` : undefined}>Hoy te toca</SectionTitle>
        {todo ? (
          <ul className="divide-y divide-white/10 text-sm">
            {pending.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 py-3">
                {pill("bg-warn/15 text-warn", "Campaña")}
                <span className="min-w-0 flex-1"><strong>{c.name}</strong> espera tu aprobación</span>
                <Link href={`/app/artista/campanas/${c.id}`} className="btn-primary min-h-11 text-xs">Revisar</Link>
              </li>
            ))}
            {props.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 py-3">
                {pill("bg-brand/15 text-brand", "Propuesta")}
                <span className="min-w-0 flex-1"><strong>{cname(p.creator_id)}</strong> pide {formatMoney(p.proposed_cents)}/vídeo en {campName(p.campaign_id)} <span className="text-xs text-white/60">· {ageEs(p.created_at)}</span></span>
                <Link href={`/app/artista/campanas/${p.campaign_id}?t=propuestas`} className="btn-secondary min-h-11 text-xs">Decidir</Link>
              </li>
            ))}
            {toReview.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-3 py-3">
                {pill("bg-ok/15 text-ok", "Vídeo")}
                <span className="min-w-0 flex-1"><strong>{cname(v.creator_id)}</strong> ha subido un vídeo en {campName(v.campaign_id)} <span className="text-xs text-white/60">· {ageEs(v.created_at)}</span></span>
                <Link href={`/app/artista/campanas/${v.campaign_id}?t=videos`} className="btn-secondary min-h-11 text-xs">Revisar</Link>
              </li>
            ))}
            {pubReview.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-3 py-3">
                {pill("bg-brand/15 text-brand", "Publicación")}
                <span className="min-w-0 flex-1">Revisa a mano la publicación de <strong>{cname(v.creator_id)}</strong> en {campName(v.campaign_id)}{v.publication_submitted_at ? <span className="text-xs text-white/60"> · {ageEs(v.publication_submitted_at)}</span> : null}</span>
                <Link href={`/app/artista/campanas/${v.campaign_id}?t=videos&estado=publicacion`} className="btn-secondary min-h-11 text-xs">Revisar</Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-white/60">No tienes nada pendiente. Te avisamos cuando un creador proponga un precio o suba un vídeo.</p>
        )}
      </Panel>
      {(waiting > 0 || overdue.length > 0) && (
        <Panel className="mt-6">
          <SectionTitle icon="clock" aside={`${waiting + overdue.length}`}>Esperando al creador</SectionTitle>
          <ul className="divide-y divide-white/10 text-sm">
            {overdue.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 py-3">
                {pill("bg-danger/15 text-danger", "Fuera de plazo")}
                <span className="min-w-0 flex-1"><strong>{cname(a.creator_id)}</strong> no ha entregado en {campName(a.campaign_id)}{a.deadline_at ? <span className="text-xs text-white/60"> · venció {ageEs(a.deadline_at)}</span> : null}</span>
                <Link href={`/app/artista/campanas/${a.campaign_id}?t=creadores`} className="btn-secondary min-h-11 text-xs">Ver</Link>
              </li>
            ))}
            {counters.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 py-3">
                {pill("bg-brand/15 text-brand", "Contraoferta")}
                <span className="min-w-0 flex-1">Ofreciste {formatMoney(a.counter_cents)} a <strong>{cname(a.creator_id)}</strong> en {campName(a.campaign_id)}{a.decided_at ? <span className="text-xs text-white/60"> · {ageEs(a.decided_at)}</span> : null}</span>
                <Link href={`/app/artista/campanas/${a.campaign_id}?t=propuestas`} className="btn-ghost min-h-11 text-xs">Ver</Link>
              </li>
            ))}
            {changes.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-3 py-3">
                {pill("bg-white/10 text-white/80", "Cambios pedidos")}
                <span className="min-w-0 flex-1"><strong>{cname(v.creator_id)}</strong> aún no ha reenviado su vídeo de {campName(v.campaign_id)}{v.decided_at ? <span className="text-xs text-white/60"> · {ageEs(v.decided_at)}</span> : null}</span>
                <Link href={`/app/artista/campanas/${v.campaign_id}?t=videos&estado=cambios`} className="btn-ghost min-h-11 text-xs">Ver</Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <div className="mt-6 grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <Panel>
          <SectionTitle icon="campaigns">Últimas campañas</SectionTitle>
          {campaigns.length ? (
            <ul className="divide-y divide-white/10 text-sm">
              {campaigns.slice(0, 6).map((c) => (
                <li key={c.id}>
                  <Link href={`/app/artista/campanas/${c.id}`} className="flex min-h-11 items-center gap-3 py-3 hover:text-brand">
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{c.name}</span>
                      <span className="block truncate text-xs text-white/60">{[c.artist_name, c.song_title].filter(Boolean).join(" – ") || "—"}</span>
                    </span>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${CAMPAIGN_STATUS[c.status].tone}`}>{CAMPAIGN_STATUS[c.status].label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon="campaigns" title="Todavía no hay campañas" text="Propón tu primera campaña: Viralizamos la revisa y la publica para los creadores." action={<Link href="/app/artista/campanas/nueva" className="btn-primary min-h-11">Nueva campaña</Link>} />
          )}
          {inReview.length > 0 && <p className="mt-3 text-xs text-white/60">{inReview.length} campaña{inReview.length > 1 ? "s" : ""} en revisión por Viralizamos.</p>}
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
