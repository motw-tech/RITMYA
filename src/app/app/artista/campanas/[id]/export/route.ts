import { requireRole } from "@/lib/auth";
import { getOrgForCampaign } from "@/lib/orgs";
import { createAdminClient } from "@/lib/supabase/admin";
import { VIDEO_STATUS, videoPrice } from "@/lib/economics";
import { csvResponse, eurCell, toCsv } from "@/lib/csv";
import { formatDateTimeEs } from "@/lib/dates";

/** Vídeos de una campaña con su creador, estado, precio y cargo, en CSV (#247). Solo para miembros de su organización. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await requireRole("artist");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("No encontrada", { status: 404 });
  const bundle = await getOrgForCampaign(s, id);
  if (!bundle) return new Response("No encontrada", { status: 404 });
  const admin = createAdminClient();
  const { data: c } = await admin.from("campaigns").select("id, name, status").eq("id", id).eq("org_id", bundle.org.id).maybeSingle();
  if (!c || c.status === "draft") return new Response("No encontrada", { status: 404 });
  const [{ data: videos }, { data: apps }, { data: txs }] = await Promise.all([
    admin.from("campaign_videos").select("id, creator_id, application_id, campaign_id, status, price_cents, video_url, created_at, decided_at").eq("campaign_id", id).order("created_at").limit(5000),
    admin.from("campaign_applications").select("id, creator_id, campaign_id, status, agreed_cents").eq("campaign_id", id),
    admin.from("org_transactions").select("video_id, amount_cents, kind").eq("campaign_id", id).not("video_id", "is", null).limit(10000),
  ]);
  const ids = [...new Set((videos ?? []).map((v) => v.creator_id))];
  const { data: creators } = ids.length ? await admin.from("creators").select("user_id, display_name").in("user_id", ids) : { data: [] as { user_id: string; display_name: string | null }[] };
  const charged = new Map<string, number>();
  for (const t of txs ?? []) if (t.video_id) charged.set(t.video_id, (charged.get(t.video_id) ?? 0) - t.amount_cents);
  const body = toCsv(
    ["Creador", "Estado", "Subido", "Decidido", "Precio acordado (€)", "Cargado a la organización (€)", "Enlace"],
    (videos ?? []).map((v) => [
      creators?.find((x) => x.user_id === v.creator_id)?.display_name ?? v.creator_id,
      VIDEO_STATUS[v.status]?.label ?? v.status,
      formatDateTimeEs(v.created_at),
      v.decided_at ? formatDateTimeEs(v.decided_at) : "",
      eurCell(videoPrice(v, apps?.find((a) => a.id === v.application_id))),
      eurCell(charged.get(v.id) ?? 0),
      v.video_url ?? "",
    ]),
  );
  return csvResponse(`videos-${c.name}-${new Date().toISOString().slice(0, 10)}.csv`, body);
}
