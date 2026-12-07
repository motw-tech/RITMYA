import type { Campaign } from "@/lib/database.types";
import { toOrgGross, toOrgPrice } from "@/lib/economics";

/** Lo que el formulario de campaña del artista necesita: importes ya en bruto y sin nada que delate el servicio. */
export type ArtistCampaignView = Pick<
  Campaign,
  | "id" | "status" | "name" | "artist_name" | "song_title" | "brief" | "rules" | "hashtags" | "sound_url" | "material_url"
  | "cover_url" | "cover_video_url" | "start_date" | "end_date" | "delivery_days" | "max_creators" | "formats"
  | "selection_mode" | "review_mode" | "trend_by_ritmya"
  | "budget_cents" | "suggested_min_cents" | "suggested_max_cents"
> & { service_fees: { all: true } | null };

/**
 * La campaña como la ve el artista (auditoría 14/11/2026), construida en el servidor: bolsa y máximos por vídeo con su
 * servicio dentro (÷ 0,80 con un 20 %). No viajan al navegador el % de servicio, el CPM, los premios ni las comisiones: con ellos y
 * el importe en bruto se podía deducir lo que se queda Ritmya.
 */
export function artistCampaignView(c: Campaign, servicePct: number): ArtistCampaignView {
  const fees = c.service_fees;
  const all = !!fees && typeof fees === "object" && !Array.isArray(fees) && "all" in fees;
  return {
    id: c.id,
    status: c.status,
    name: c.name,
    artist_name: c.artist_name,
    song_title: c.song_title,
    brief: c.brief,
    rules: c.rules,
    hashtags: c.hashtags,
    sound_url: c.sound_url,
    material_url: c.material_url,
    cover_url: c.cover_url,
    cover_video_url: c.cover_video_url,
    start_date: c.start_date,
    end_date: c.end_date,
    delivery_days: c.delivery_days,
    max_creators: c.max_creators,
    formats: c.formats,
    selection_mode: c.selection_mode,
    review_mode: c.review_mode,
    trend_by_ritmya: c.trend_by_ritmya,
    service_fees: all ? { all: true } : null,
    budget_cents: toOrgGross(c.budget_cents, servicePct),
    suggested_min_cents: toOrgPrice(c.suggested_min_cents, servicePct),
    suggested_max_cents: toOrgPrice(c.suggested_max_cents, servicePct),
  };
}
