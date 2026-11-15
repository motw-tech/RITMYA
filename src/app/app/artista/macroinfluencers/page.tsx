import Link from "next/link";
import { Banner, EmptyState } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getMyOrg, getOrgCampaignList } from "@/lib/orgs";
import { createAdminClient } from "@/lib/supabase/admin";
import { must } from "@/lib/must";
import { toOrgPrice } from "@/lib/economics";
import { campaignFormats, parseCpmByFormat } from "@/lib/campaign-formats";
import { isProductPlatform } from "@/lib/platforms";
import { MacroCard, type MacroCampaign, type MacroView } from "./MacroCard";

export const metadata = { title: "Macroinfluencers" };

/**
 * Macroinfluencers (16/11/2026): creadores muy grandes con un precio fijo por vídeo pactado por Ritmya, igual en
 * cualquier campaña (sin CPM ni máximo de la campaña). La organización ve ese precio con su servicio dentro, como el de
 * cualquier creador, y puede añadirlos a sus campañas en marcha.
 */
export default async function ArtistMacros() {
  const s = await requireRole("artist");
  const bundle = await getMyOrg(s);
  if (!bundle) {
    return <EmptyState icon="user" title="Primero crea tu organización" text="Los macroinfluencers se añaden a tus campañas." />;
  }
  const admin = createAdminClient();
  const [creators, campaigns] = await Promise.all([
    admin
      .from("creators")
      .select("user_id, display_name, avatar_url, niches, macro_price_cents, creator_accounts(platform, handle, followers, median_views_30d, link_status)")
      .eq("macro", true)
      .eq("review_status", "approved")
      .order("display_name")
      .then((r) => must(r, "macroinfluencers") ?? []),
    getOrgCampaignList(bundle.org.id),
  ]);
  const pct = Number(bundle.org.service_pct) || 0;
  const open = campaigns.filter((c) => c.status === "approved" || c.status === "active");
  const ids = open.map((c) => c.id);
  const extra = ids.length
    ? must(await admin.from("campaigns").select("id, platforms, cpm_by_format").in("id", ids), "campañas") ?? []
    : [];
  const extraById = new Map(extra.map((x) => [x.id, x]));
  const macroCampaigns: MacroCampaign[] = open.map((c) => {
    const x = extraById.get(c.id);
    const byFormat = parseCpmByFormat(x?.cpm_by_format);
    return {
      id: c.id,
      name: c.name,
      platforms: (x?.platforms ?? []).filter(isProductPlatform),
      formats: byFormat ? campaignFormats(c).filter((f) => byFormat[f] != null) : [],
      ritmya: c.selection_mode === "ritmya",
    };
  });
  const views: MacroView[] = creators
    .filter((c) => c.macro_price_cents != null)
    .map((c) => ({
      id: c.user_id,
      name: c.display_name || "Creador",
      avatar: c.avatar_url,
      niches: c.niches ?? [],
      priceCents: toOrgPrice(c.macro_price_cents!, pct),
      accounts: (c.creator_accounts ?? [])
        .flatMap((a) => (a.link_status === "linked" && isProductPlatform(a.platform) ? [{ platform: a.platform, handle: a.handle, followers: a.followers, median: a.median_views_30d }] : [])),
    }));

  return (
    <>
      <Banner icon="sparkles" title="Macro" highlight="influencers" subtitle="Creadores muy grandes con un precio fijo por vídeo, el mismo en cualquier campaña. Añádelos a una campaña en marcha: su precio queda reservado en la bolsa y él sube su vídeo como cualquier creador." />
      {views.length === 0 ? (
        <EmptyState icon="user" title="Aún no hay macroinfluencers" text="Cuando Ritmya cierre acuerdos con creadores grandes, aparecerán aquí con su precio." />
      ) : (
        <>
          {macroCampaigns.length === 0 && (
            <p className="mb-4 rounded-lg border border-border bg-surface px-4 py-3 text-sm text-muted">
              Para añadir un macroinfluencer necesitas una campaña publicada. <Link href="/app/artista/campanas/nueva" className="font-medium text-foreground underline">Crea una campaña</Link>.
            </p>
          )}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {views.map((m) => (
              <MacroCard key={m.id} macro={m} campaigns={macroCampaigns} />
            ))}
          </div>
        </>
      )}
    </>
  );
}
