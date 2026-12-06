import { requireRole } from "@/lib/auth";
import { getOrgForCampaign } from "@/lib/orgs";
import { createAdminClient } from "@/lib/supabase/admin";
import { toOrgGross, toOrgPrice, VIDEO_STATUS, videoPrice } from "@/lib/economics";
import { campaignServicePct } from "@/lib/campaign-service";
import { csvResponse, eurCell, toCsv } from "@/lib/csv";
import { formatDateTimeEs } from "@/lib/dates";
import { PUBLICATION_STATUS, type PublicationStatus } from "@/lib/publication";
import { BONUS_STATUS, type BonusStatus } from "@/lib/bonus";
import { fetchAll, inChunks } from "@/lib/paginate";

/**
 * Vídeos de una campaña con su creador, estado, precio, cargo, publicación, views y bonus, en CSV (#247, #353).
 * El cargo incluye los bonus (se cargan sin vídeo: se atribuyen por el movimiento del creador) y resta las
 * anulaciones (#329). Solo para miembros de su organización. Importes en bruto, con el % de servicio de la
 * organización dentro, como en el panel (reunión del 06/11/2026).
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
  // Todas las filas paginando con .range() (#auditoría I9): PostgREST corta a 1000 sin avisar. Desempate por id.
  const [videos, apps, txs] = await Promise.all([
    fetchAll((from, to) =>
      admin
        .from("campaign_videos")
        .select("id, creator_id, application_id, campaign_id, status, price_cents, video_url, published_url, publication_status, views, views_7d, views_30d, bonus_status, bonus_reserved_cents, created_at, decided_at")
        .eq("campaign_id", id)
        .order("created_at")
        .order("id")
        .range(from, to),
    ),
    fetchAll((from, to) => admin.from("campaign_applications").select("id, creator_id, campaign_id, status, agreed_cents").eq("campaign_id", id).order("id").range(from, to)),
    fetchAll((from, to) => admin.from("org_transactions").select("video_id, earning_id, amount_cents, kind").eq("campaign_id", id).in("kind", ["charge", "adjustment"]).order("id").range(from, to)),
  ]);
  // Bonus y sus anulaciones: sin video_id en el cargo, pero el movimiento del creador sí lo tiene (#329). Por lotes de 200 ids (I8).
  const earningIds = txs.filter((t) => !t.video_id && t.earning_id).map((t) => t.earning_id as string);
  const [earnings, creators] = await Promise.all([
    inChunks(earningIds, (x) => admin.from("earnings").select("id, video_id").in("id", x)),
    inChunks(videos.map((v) => v.creator_id), (x) => admin.from("creators").select("user_id, display_name").in("user_id", x)),
  ]);
  const earningVideo = new Map(earnings.map((e) => [e.id, e.video_id]));
  const creatorName = new Map(creators.map((x) => [x.user_id, x.display_name]));
  const appById = new Map(apps.map((a) => [a.id, a]));
  const charged = new Map<string, number>();
  for (const t of txs) {
    const vid = t.video_id ?? (t.earning_id ? earningVideo.get(t.earning_id) : null) ?? null;
    if (vid) charged.set(vid, (charged.get(vid) ?? 0) - t.amount_cents);
  }
  // Importes como en la ficha: con el % de la campaña (fijado al crearla; docs/precios-y-comisiones.md).
  const pct = await campaignServicePct(id, bundle.org.service_pct);
  const eur = (cents: number | null | undefined) => eurCell(toOrgPrice(cents, pct));
  const body = toCsv(
    ["Creador", "Estado", "Subido", "Decidido", "Precio acordado (€)", "Cargado a la organización (€)", "Enlace", "Publicación", "Views", "Views 7 d", "Views 30 d", "Bonus por vídeo", "Bonus por vídeo (€)"],
    videos.map((v) => [
      creatorName.get(v.creator_id) ?? v.creator_id,
      VIDEO_STATUS[v.status]?.label ?? v.status,
      formatDateTimeEs(v.created_at),
      v.decided_at ? formatDateTimeEs(v.decided_at) : "",
      eur(videoPrice(v, v.application_id ? appById.get(v.application_id) : undefined)),
      // Lo cargado al saldo, como en Saldo y facturas (÷ 0,80); el precio acordado, igual (toOrgPrice).
      eurCell(toOrgGross(charged.get(v.id) ?? 0, pct)),
      // Desde el flujo de borrador el enlace es el de la publicación; video_url solo en vídeos antiguos (#353).
      v.published_url ?? v.video_url ?? "",
      v.status === "approved" ? PUBLICATION_STATUS[(v.publication_status ?? "pending") as PublicationStatus]?.label ?? "" : "",
      v.views ?? "",
      v.views_7d ?? "",
      v.views_30d ?? "",
      // El bonus solo está en juego con el vídeo aprobado (uno anulado o rechazado no lo cobra, como PublicationPanel).
      v.status === "approved" && v.bonus_status ? BONUS_STATUS[v.bonus_status as BonusStatus]?.label ?? v.bonus_status : "",
      v.status === "approved" && v.bonus_status && v.bonus_status !== "missed" && v.bonus_status !== "void" ? eur(v.bonus_reserved_cents ?? 0) : "",
    ]),
  );
  return csvResponse(`videos-${c.name}-${new Date().toISOString().slice(0, 10)}.csv`, body);
}
