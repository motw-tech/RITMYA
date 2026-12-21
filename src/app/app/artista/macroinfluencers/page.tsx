import { campaignServicePcts } from "@/lib/campaign-service";
import Link from "next/link";
import { Banner, EmptyState, Panel, SectionTitle } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getMyOrg } from "@/lib/orgs";
import { memberCan } from "@/lib/campaign-rules";
import { createAdminClient } from "@/lib/supabase/admin";
import { must } from "@/lib/must";
import { toOrgGross, toOrgPrice } from "@/lib/economics";
import { formatMoney } from "@/lib/pricing";
import { formatDateEs } from "@/lib/dates";
import { isProductPlatform, platformLabel } from "@/lib/platforms";
import { MacroCard, WithdrawProposal, type MacroView } from "./MacroCard";

export const metadata = { title: "Macroinfluencers" };

const DEAL_STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: "Esperando respuesta", tone: "bg-warn/15 text-warn" },
  accepted: { label: "Aceptada", tone: "bg-ok/15 text-ok" },
  rejected: { label: "Rechazada", tone: "bg-foreground/[0.07] text-muted" },
  finished: { label: "Terminada", tone: "bg-foreground/[0.07] text-muted" },
  cancelled: { label: "Cancelada", tone: "bg-foreground/[0.07] text-muted" },
};

/**
 * Macroinfluencers (16/11/2026): creadores muy grandes con un precio fijo por vídeo pactado por Ritmya. Van aparte de
 * las campañas normales: el artista les propone N vídeos a ese precio (lo ve con su servicio dentro, un solo importe) y
 * el creador acepta o rechaza. Cada propuesta es una campaña especial (kind 'macro') con su propia ficha.
 */
export default async function ArtistMacros({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const s = await requireRole("artist");
  // Bloque 6b: la misma pantalla para los creadores de contenido de música (?tipo=musica), con su precio fijo de Ritmya.
  const music = (await searchParams).tipo === "musica";
  const bundle = await getMyOrg(s);
  if (!bundle) {
    return <EmptyState icon="user" title="Primero crea tu organización" text="Las propuestas a macroinfluencers se pagan con el saldo de tu organización." />;
  }
  const admin = createAdminClient();
  const [creators, deals] = await Promise.all([
    admin
      .from("creators")
      .select("user_id, display_name, avatar_url, niches, macro_price_cents, fixed_price_cents, creator_accounts(platform, handle, followers, median_views_30d, link_status)")
      .eq(music ? "content_creator" : "macro", true)
      .eq("review_status", "approved")
      .order("display_name")
      .then((r) => must(r, "macroinfluencers") ?? []),
    admin
      .from("campaigns")
      .select("id, name, status, budget_cents, max_videos_per_creator, platforms, end_date, created_at, macro_creator_id, collab_type, campaign_applications(status, counter_cents, agreed_cents), campaign_videos(status)")
      .eq("org_id", bundle.org.id)
      .eq("kind", "macro")
      .or(music ? "collab_type.eq.music" : "collab_type.is.null,collab_type.eq.macro")
      .order("created_at", { ascending: false })
      .limit(100)
      .then((r) => must(r, "propuestas a macroinfluencers") ?? []),
  ]);
  const pct = Number(bundle.org.service_pct) || 0;
  // Las propuestas ya hechas, con el % de su campaña (fijado al crearla, 05/12/2026); los precios nuevos, con el de la organización.
  const dealPcts = await campaignServicePcts(deals, () => pct);
  const canPropose = memberCan(bundle.membership, "money") && bundle.org.review_status === "approved";
  const names = new Map(creators.map((c) => [c.user_id, c.display_name || "Creador"]));
  const missing = deals.map((d) => d.macro_creator_id).filter((id): id is string => !!id && !names.has(id));
  if (missing.length) {
    const { data } = await admin.from("creators").select("user_id, display_name").in("user_id", missing);
    for (const c of data ?? []) names.set(c.user_id, c.display_name || "Creador");
  }
  const priceOf = (c: (typeof creators)[number]) => (music ? c.fixed_price_cents : c.macro_price_cents);
  const views: MacroView[] = creators
    .filter((c) => priceOf(c) != null)
    .map((c) => ({
      id: c.user_id,
      name: c.display_name || "Creador",
      avatar: c.avatar_url,
      niches: c.niches ?? [],
      priceCents: toOrgPrice(priceOf(c)!, pct),
      reserveCents: toOrgGross(priceOf(c)!, pct),
      netCents: priceOf(c)!,
      servicePct: pct,
      accounts: (c.creator_accounts ?? []).flatMap((a) => (a.link_status === "linked" && isProductPlatform(a.platform) ? [{ platform: a.platform, handle: a.handle, followers: a.followers, median: a.median_views_30d }] : [])),
    }));

  const dealState = (d: (typeof deals)[number]) => {
    const app = d.campaign_applications?.[0];
    if (d.status === "cancelled") return app?.status === "withdrawn" || app?.status === "rejected" ? "rejected" : "cancelled";
    if (d.status === "finished") return "finished";
    if (app?.status === "accepted") return "accepted";
    return "pending";
  };

  return (
    <>
      {music ? (
        <Banner icon="music" title="Creadores de" highlight="contenido" subtitle="Cuentas que hablan de música y recomiendan canciones, con un precio fijo por vídeo. Les propones los vídeos y, si aceptan, te mandan el guion, después el borrador y después publican: tú apruebas cada paso. Tienen 24 h para cada uno. Se paga con tu saldo." />
      ) : (
        <Banner icon="sparkles" title="Macro" highlight="influencers" subtitle="Creadores muy grandes con un precio fijo por vídeo. Les propones los vídeos que quieras a ese precio y, si aceptan, te mandan el borrador: lo apruebas y lo publican (24 h para cada paso). Se paga con tu saldo." />
      )}
      <nav className="mb-6 flex gap-2" aria-label="Tipo de creador">
        <Link href="/app/artista/macroinfluencers" className={`rounded-full border px-4 py-1.5 text-sm font-semibold ${music ? "border-border text-muted" : "border-brand bg-brand/10"}`} aria-current={music ? undefined : "page"}>Macroinfluencers</Link>
        <Link href="/app/artista/macroinfluencers?tipo=musica" className={`rounded-full border px-4 py-1.5 text-sm font-semibold ${music ? "border-brand bg-brand/10" : "border-border text-muted"}`} aria-current={music ? "page" : undefined}>Creadores de contenido</Link>
      </nav>

      {deals.length > 0 && (
        <Panel className="mb-6">
          <SectionTitle icon="campaigns">Tus propuestas</SectionTitle>
          <ul className="divide-y divide-border">
            {deals.map((d) => {
              const st = DEAL_STATUS[dealState(d)];
              const n = d.max_videos_per_creator ?? 1;
              const unit = d.campaign_applications?.[0]?.agreed_cents ?? d.campaign_applications?.[0]?.counter_cents ?? (d.budget_cents != null ? Math.round(d.budget_cents / n) : null);
              const done = (d.campaign_videos ?? []).filter((v) => v.status === "approved").length;
              return (
                <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
                  <div className="min-w-0 flex-1 basis-48">
                    <Link href={`/app/artista/campanas/${d.id}`} className="font-medium hover:underline [overflow-wrap:anywhere]">{d.name}</Link>
                    <p className="text-xs text-muted">
                      {names.get(d.macro_creator_id ?? "") ?? "Creador"} · {n} vídeo{n === 1 ? "" : "s"} en {platformLabel(d.platforms?.[0])}
                      {unit != null ? ` · ${formatMoney(toOrgPrice(unit, dealPcts.get(d.id) ?? pct))} por vídeo` : ""}
                      {dealState(d) === "accepted" ? ` · ${done}/${n} aprobados` : ""}
                      {d.end_date ? ` · hasta el ${formatDateEs(d.end_date)}` : ""}
                    </p>
                  </div>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.tone}`}>{st.label}</span>
                  {dealState(d) === "pending" && canPropose && <WithdrawProposal campaignId={d.id} />}
                </li>
              );
            })}
          </ul>
        </Panel>
      )}

      {views.length === 0 ? (
        <EmptyState icon="user" title={music ? "Aún no hay creadores de contenido" : "Aún no hay macroinfluencers"} text={music ? "Cuando Ritmya dé de alta creadores que hablan de música, aparecerán aquí con su precio." : "Cuando Ritmya cierre acuerdos con creadores grandes, aparecerán aquí con su precio."} />
      ) : (
        <>
          {!canPropose && (
            <p className="mb-4 rounded-lg border border-border bg-surface px-4 py-3 text-sm text-muted">
              {bundle.org.review_status !== "approved" ? "Estamos revisando tu cuenta: podrás proponer en cuanto la aceptemos." : "Proponer mueve el saldo de la organización: lo hace el responsable o alguien con permiso de dinero."}
              {" "}<Link href="/app/artista/organizacion" className="font-medium text-foreground underline">Ver el equipo</Link>
            </p>
          )}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {views.map((m) => (
              <MacroCard key={m.id} orgId={bundle.org.id} macro={m} canPropose={canPropose} type={music ? "music" : "macro"} />
            ))}
          </div>
        </>
      )}
    </>
  );
}
