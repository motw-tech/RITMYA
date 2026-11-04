import Link from "next/link";
import { Banner, EmptyState, LinkRow, Notice, Panel, SectionTitle, Tile } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getPanelContent } from "@/lib/config";
import { getMyOrg, getOrgCampaigns } from "@/lib/orgs";
import { CAMPAIGN_STATUS, orgTypeLabel } from "@/lib/org-types";
import { formatEur, formatMoney } from "@/lib/pricing";
import { orgBalance } from "@/lib/campaign-flow";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export default async function ArtistHome() {
  const s = await requireRole("artist");
  const [bundle, panel] = await Promise.all([getMyOrg(s.userId), getPanelContent()]);
  const first = (s.profile.full_name ?? "").split(" ")[0];
  if (!bundle) {
    return (
      <>
        <Banner icon="home" title={`Hola, ${first}`} highlight="👋" subtitle="Tu cuenta todavía no está asignada a ningún artista, sello o distribuidora." />
        <Notice tone="warn" title="Falta vincular tu cuenta">Escríbenos a {panel.support_email} y te añadimos al equipo de tu organización en un momento.</Notice>
      </>
    );
  }
  const { org } = bundle;
  const [campaigns, balance] = await Promise.all([getOrgCampaigns(org.id), orgBalance(org.id)]);
  const pending = campaigns.filter((c) => c.status === "pending_approval");
  const active = campaigns.filter((c) => c.status === "active" || c.status === "approved");
  const ids = campaigns.map((c) => c.id);
  const supabase = await createClient();
  const [{ data: props }, { data: vids }] = ids.length
    ? await Promise.all([
        supabase.from("campaign_applications").select("id, campaign_id, creator_id, proposed_cents, created_at").in("campaign_id", ids).eq("status", "requested").order("created_at"),
        supabase.from("campaign_videos").select("id, campaign_id, creator_id, created_at").in("campaign_id", ids).eq("status", "submitted").order("created_at"),
      ])
    : [{ data: [] as { id: string; campaign_id: string; creator_id: string; proposed_cents: number | null; created_at: string }[] }, { data: [] as { id: string; campaign_id: string; creator_id: string; created_at: string }[] }];
  const creatorIds = [...new Set([...(props ?? []).map((p) => p.creator_id), ...(vids ?? []).map((v) => v.creator_id)])];
  const { data: creators } = creatorIds.length ? await createAdminClient().from("creators").select("user_id, display_name").in("user_id", creatorIds) : { data: [] as { user_id: string; display_name: string | null }[] };
  const cname = (uid: string) => creators?.find((x) => x.user_id === uid)?.display_name ?? "Creador";
  const campName = (id: string) => campaigns.find((c) => c.id === id)?.name ?? "Campaña";
  const todo = pending.length + (props?.length ?? 0) + (vids?.length ?? 0);
  return (
    <>
      <Banner icon="home" title={`Hola, ${first}`} highlight="👋" subtitle={`Panel de ${org.name} (${orgTypeLabel(org.type).toLowerCase()}). Aquí apruebas campañas, aceptas creadores y revisas sus vídeos.`} />
      <div className="grid gap-3 sm:grid-cols-4">
        <Tile icon="bell" label="Te toca" value={todo} hint={todo ? "Pendientes de tu decisión" : "Nada pendiente"} tone={todo ? "warn" : undefined} />
        <Tile icon="campaigns" label="Campañas en marcha" value={active.length} hint={`${campaigns.length} en total`} tone="brand" />
        <Tile icon="user" label="Propuestas de precio" value={props?.length ?? 0} hint="Creadores que quieren entrar" />
        <Tile icon="money" label="Saldo" value={formatMoney(balance)} hint="Ingresos − servicio − vídeos ± ajustes" tone={balance < 0 ? "danger" : undefined} />
      </div>
      <Panel className="mt-6">
        <SectionTitle icon="bell" aside={todo ? `${todo} pendientes` : undefined}>Hoy te toca</SectionTitle>
        {todo ? (
          <ul className="divide-y divide-white/10 text-sm">
            {pending.map((c) => (
              <li key={c.id} className="flex items-center gap-3 py-3">
                <span className="rounded-full bg-warn/15 px-2 py-0.5 text-[11px] font-semibold text-warn">Campaña</span>
                <span className="min-w-0 flex-1 truncate"><strong>{c.name}</strong> espera tu aprobación</span>
                <Link href={`/app/artista/campanas/${c.id}`} className="btn-primary text-xs">Revisar</Link>
              </li>
            ))}
            {(props ?? []).map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-3">
                <span className="rounded-full bg-brand/15 px-2 py-0.5 text-[11px] font-semibold text-brand">Propuesta</span>
                <span className="min-w-0 flex-1 truncate"><strong>{cname(p.creator_id)}</strong> pide {formatEur(p.proposed_cents)}/vídeo en {campName(p.campaign_id)}</span>
                <Link href={`/app/artista/campanas/${p.campaign_id}?t=propuestas`} className="btn-secondary text-xs">Decidir</Link>
              </li>
            ))}
            {(vids ?? []).map((v) => (
              <li key={v.id} className="flex items-center gap-3 py-3">
                <span className="rounded-full bg-ok/15 px-2 py-0.5 text-[11px] font-semibold text-ok">Vídeo</span>
                <span className="min-w-0 flex-1 truncate"><strong>{cname(v.creator_id)}</strong> ha subido un vídeo en {campName(v.campaign_id)}</span>
                <Link href={`/app/artista/campanas/${v.campaign_id}?t=videos`} className="btn-secondary text-xs">Revisar</Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-white/50">No tienes nada pendiente. Te avisamos por email cuando un creador proponga un precio o suba un vídeo.</p>
        )}
      </Panel>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <Panel>
          <SectionTitle icon="campaigns">Últimas campañas</SectionTitle>
          {campaigns.length ? (
            <ul className="divide-y divide-white/10 text-sm">
              {campaigns.slice(0, 6).map((c) => (
                <li key={c.id}>
                  <Link href={`/app/artista/campanas/${c.id}`} className="flex items-center gap-3 py-3 hover:text-brand">
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{c.name}</span>
                      <span className="block truncate text-xs text-white/50">{[c.artist_name, c.song_title].filter(Boolean).join(" – ") || "—"}</span>
                    </span>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${CAMPAIGN_STATUS[c.status].tone}`}>{CAMPAIGN_STATUS[c.status].label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon="campaigns" title="Todavía no hay campañas" text="Cuando Viralizamos prepare la primera con vosotros, aparecerá aquí para que la aprobéis." />
          )}
        </Panel>
        <div className="space-y-3">
          <LinkRow href="/app/artista/campanas" icon="campaigns" title="Mis campañas" text="Todas, con su estado y sus creadores." />
          <LinkRow href="/app/artista/dinero" icon="money" title="Saldo y facturas" text="Movimientos con su motivo y facturas para descargar." />
          <LinkRow href="/app/artista/organizacion" icon="referrals" title="Datos y equipo" text="Quién entra al panel y datos de facturación." />
          <LinkRow href="/app/artista/cuenta" icon="user" title="Mi cuenta" text="Tu acceso personal." />
        </div>
      </div>
    </>
  );
}
