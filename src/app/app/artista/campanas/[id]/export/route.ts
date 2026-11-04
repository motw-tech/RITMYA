import { requireRole } from "@/lib/auth";
import { getOrgForCampaign } from "@/lib/orgs";
import { createAdminClient } from "@/lib/supabase/admin";
import { VIDEO_STATUS, videoPrice } from "@/lib/economics";
import { csvResponse, eurCell, toCsv } from "@/lib/csv";
import { formatDateTimeEs } from "@/lib/dates";
import { PUBLICATION_STATUS, type PublicationStatus } from "@/lib/publication";
import { BONUS_STATUS, type BonusStatus } from "@/lib/bonus";

/**
 * Vídeos de una campaña con su creador, estado, precio, cargo, publicación, views y bonus, en CSV (#247, #353).
 * El cargo incluye los bonus (se cargan sin vídeo: se atribuyen por el movimiento del creador) y resta las
 * anulaciones (#329). Solo para miembros de su organización.
 */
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
    admin
      .from("campaign_videos")
      .select("id, creator_id, application_id, campaign_id, status, price_cents, video_url, published_url, publication_status, views, views_7d, views_30d, bonus_status, bonus_reserved_cents, created_at, decided_at")
      .eq("campaign_id", id)
      .order("created_at")
      .limit(5000),
    admin.from("campaign_applications").select("id, creator_id, campaign_id, status, agreed_cents").eq("campaign_id", id),
    admin.from("org_transactions").select("video_id, earning_id, amount_cents, kind").eq("campaign_id", id).in("kind", ["charge", "adjustment"]).limit(10000),
  ]);
  // Bonus y sus anulaciones: sin video_id en el cargo, pero el movimiento del creador sí lo tiene (#329).
  const earningIds = [...new Set((txs ?? []).filter((t) => !t.video_id && t.earning_id).map((t) => t.earning_id as string))];
  const { data: earnings } = earningIds.length ? await admin.from("earnings").select("id, video_id").in("id", earningIds) : { data: [] as { id: string; video_id: string | null }[] };
  const ids = [...new Set((videos ?? []).map((v) => v.creator_id))];
  const { data: creators } = ids.length ? await admin.from("creators").select("user_id, display_name").in("user_id", ids) : { data: [] as { user_id: string; display_name: string | null }[] };
  const charged = new Map<string, number>();
  for (const t of txs ?? []) {
    const vid = t.video_id ?? earnings?.find((e) => e.id === t.earning_id)?.video_id ?? null;
    if (vid) charged.set(vid, (charged.get(vid) ?? 0) - t.amount_cents);
  }
  const body = toCsv(
    ["Creador", "Estado", "Subido", "Decidido", "Precio acordado (€)", "Cargado a la organización (€)", "Enlace", "Publicación", "Views", "Views 7 d", "Views 30 d", "Bonus", "Bonus (€)"],
    (videos ?? []).map((v) => [
      creators?.find((x) => x.user_id === v.creator_id)?.display_name ?? v.creator_id,
      VIDEO_STATUS[v.status]?.label ?? v.status,
      formatDateTimeEs(v.created_at),
      v.decided_at ? formatDateTimeEs(v.decided_at) : "",
      eurCell(videoPrice(v, apps?.find((a) => a.id === v.application_id))),
      eurCell(charged.get(v.id) ?? 0),
      // Desde el flujo de borrador el enlace es el de la publicación; video_url solo en vídeos antiguos (#353).
      v.published_url ?? v.video_url ?? "",
      v.status === "approved" ? PUBLICATION_STATUS[(v.publication_status ?? "pending") as PublicationStatus]?.label ?? "" : "",
      v.views ?? "",
      v.views_7d ?? "",
      v.views_30d ?? "",
      v.bonus_status ? BONUS_STATUS[v.bonus_status as BonusStatus]?.label ?? v.bonus_status : "",
      v.bonus_status && v.bonus_status !== "missed" && v.bonus_status !== "void" ? eurCell(v.bonus_reserved_cents ?? 0) : "",
    ]),
  );
  return csvResponse(`videos-${c.name}-${new Date().toISOString().slice(0, 10)}.csv`, body);
}
