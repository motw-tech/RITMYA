import { notFound } from "next/navigation";
import { campaignServicePct } from "@/lib/campaign-service";
import { CampaignReport } from "@/components/app/CampaignReport";
import { requireRole } from "@/lib/auth";
import { getTheme } from "@/lib/config";
import { campaignPrizeInfo } from "@/lib/prize-data";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { fetchAll, inChunks } from "@/lib/paginate";
import { must } from "@/lib/must";
import { createAdminClient } from "@/lib/supabase/admin";
import { campaignSoundReport } from "@/lib/sound-report";

/**
 * Informe de la campaña (versión admin): el mismo que ve la organización, con los importes en bruto y en neto.
 */
export default async function AdminCampaignReport({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("admin");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = createAdminClient();
  const [cRes, videos, theme, flow] = await Promise.all([
    admin.from("campaigns").select("*").eq("id", id).maybeSingle(),
    fetchAll((from, to) => admin.from("campaign_videos").select("*").eq("campaign_id", id).eq("status", "approved").order("id").range(from, to)),
    getTheme(),
    getCampaignFlow(),
  ]);
  const c = must(cRes, "campaña");
  if (!c) notFound();
  const creatorIds = [...new Set(videos.map((v) => v.creator_id))];
  const [orgRes, creators, prizes, sound] = await Promise.all([
    admin.from("organizations").select("name, service_pct, spotify_url").eq("id", c.org_id).maybeSingle(),
    inChunks(creatorIds, (x) => admin.from("creators").select("user_id, display_name").in("user_id", x)),
    campaignPrizeInfo(c).catch(() => "error" as const),
    campaignSoundReport(c),
  ]);
  const org = must(orgRes, "organización");
  return (
    <CampaignReport
      campaign={c}
      orgName={org?.name ?? "—"}
      servicePct={await campaignServicePct(c.id, org?.service_pct)}
      videos={videos}
      names={Object.fromEntries(creators.map((x) => [x.user_id, x.display_name ?? "Creador"]))}
      prizes={prizes}
      audience="admin"
      logo={{ src: theme.logo_url, height: theme.logo_height, name: theme.site_name }}
      homeHref="/app/admin"
      backHref={`/app/admin/campanas/${c.id}`}
      spotifyUrl={org?.spotify_url}
      measureDays={flow.bonus_day}
      sound={sound}
    />
  );
}
