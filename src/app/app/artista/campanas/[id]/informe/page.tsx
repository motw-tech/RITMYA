import { campaignServicePct } from "@/lib/campaign-service";
import { notFound } from "next/navigation";
import { CampaignReport } from "@/components/app/CampaignReport";
import { requireRole } from "@/lib/auth";
import { getTheme } from "@/lib/config";
import { getOrgForCampaign } from "@/lib/orgs";
import { campaignPrizeInfo } from "@/lib/prize-data";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { fetchAll, inChunks } from "@/lib/paginate";
import { createAdminClient } from "@/lib/supabase/admin";
import { campaignSoundReport } from "@/lib/sound-report";

/**
 * Informe de la campaña para la organización (reunión del 06/11/2026): imprimible o en PDF, con la marca. Solo
 * lectura (vale también en modo vista). Mismo acceso que la ficha: la organización sale de la campaña y la campaña se
 * lee con RLS; importes en bruto, con el % de servicio de la organización dentro.
 */
export default async function ArtistCampaignReport({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireRole("artist");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  // Auditoría 14/11/2026: campañas, propuestas y vídeos guardan importes en neto; el artista ya no los lee con su sesión
  // (RLS) sino aquí, en el servidor, y la campaña se valida contra su organización antes de pintar nada.
  const supabase = createAdminClient();
  const [bundle, { data: campaign }, videos, theme, flow] = await Promise.all([
    getOrgForCampaign(s, id),
    supabase.from("campaigns").select("*").eq("id", id).neq("status", "draft").maybeSingle(),
    // Todos los aprobados, paginando (PostgREST corta a 1000 filas sin avisar). Desempate por id.
    fetchAll((from, to) => supabase.from("campaign_videos").select("*").eq("campaign_id", id).eq("status", "approved").order("id").range(from, to)),
    getTheme(),
    getCampaignFlow(),
  ]);
  if (!bundle || !campaign || campaign.org_id !== bundle.org.id) notFound();
  const creatorIds = [...new Set(videos.map((v) => v.creator_id))];
  const [creators, prizes, sound] = await Promise.all([
    inChunks(creatorIds, (x) => createAdminClient().from("creators").select("user_id, display_name").in("user_id", x)),
    campaignPrizeInfo(campaign).catch(() => "error" as const),
    campaignSoundReport(campaign),
  ]);
  return (
    <CampaignReport
      campaign={campaign}
      orgName={bundle.org.name}
      servicePct={await campaignServicePct(campaign.id, bundle.org.service_pct)}
      videos={videos}
      names={Object.fromEntries(creators.map((x) => [x.user_id, x.display_name ?? "Creador"]))}
      prizes={prizes}
      audience="org"
      logo={{ src: theme.logo_url, height: theme.logo_height, name: theme.site_name }}
      homeHref="/app/artista"
      backHref={`/app/artista/campanas/${campaign.id}`}
      spotifyUrl={bundle.org.spotify_url}
      measureDays={flow.bonus_day}
      sound={sound}
    />
  );
}
