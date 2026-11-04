import type { CampaignVideo } from "@/lib/database.types";

/** Coste real de un vídeo para la organización: su precio si está pagado + el bonus si se ha cargado (#146). */
export function videoCost(v: Pick<CampaignVideo, "earning_id" | "price_cents" | "bonus_status" | "bonus_reserved_cents" | "status">): number {
  if (v.status !== "approved") return 0;
  return (v.earning_id ? v.price_cents ?? 0 : 0) + (v.bonus_status === "pending" || v.bonus_status === "granted" ? v.bonus_reserved_cents ?? 0 : 0);
}

/** CPM = coste / views × 1.000 (null si aún no hay views medidas). */
export function cpmCents(costCents: number, views: number): number | null {
  return views > 0 ? Math.round((costCents / views) * 1000) : null;
}
