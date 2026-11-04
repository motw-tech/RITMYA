import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPricingParams } from "@/lib/config";
import { proposalRangeFor } from "@/lib/pricing";
import { isProductPlatform } from "@/lib/platforms";
import { reportError } from "@/lib/db";
import type { Campaign, CampaignApplication, CampaignVideo, Creator, CreatorAccount } from "@/lib/database.types";
import { availabilityReason, campaignAvailability, countsForMax, type Availability } from "@/lib/creator/rules";
import { SUSPENDED_TEXT } from "@/lib/creator/server";
import { countsForDeadline, isOverdue } from "@/lib/campaign-rules";

/**
 * Disponibilidad de varias campañas para el listado (#120), con la misma regla que la ficha y las acciones. La bolsa
 * sale de campaign_budget (#354): «libre» descuenta también los borradores en revisión, los aprobados sin pagar y las
 * reservas de bonus, igual que submit_video; `spent` es lo comprometido (bolsa − libre) para la barra.
 */
export async function availabilityOf(campaigns: Pick<Campaign, "id" | "status" | "end_date" | "budget_cents" | "max_creators">[]): Promise<Map<string, { availability: Availability; spent: number; free: number | null; creatorsIn: number }>> {
  const admin = createAdminClient();
  const ids = campaigns.map((c) => c.id);
  const out = new Map<string, { availability: Availability; spent: number; free: number | null; creatorsIn: number }>();
  if (!ids.length) return out;
  const { data: accepted, error } = await admin.from("campaign_applications").select("campaign_id").in("campaign_id", ids).eq("status", "accepted");
  if (error) reportError("availabilityOf: plazas", error);
  const free = await Promise.all(
    campaigns.map(async (c) => {
      if (c.budget_cents == null) return null;
      const { data, error: e } = await admin.rpc("campaign_free_cents", { p_campaign: c.id });
      if (e) reportError("availabilityOf: bolsa", e, { campaign: c.id });
      return data == null ? null : Number(data);
    }),
  );
  campaigns.forEach((c, i) => {
    const creatorsIn = (accepted ?? []).filter((a) => a.campaign_id === c.id).length;
    const spent = c.budget_cents != null && free[i] != null ? Math.max(0, c.budget_cents - free[i]!) : 0;
    out.set(c.id, { availability: campaignAvailability(c, creatorsIn, free[i]), spent, free: free[i], creatorsIn });
  });
  return out;
}

export interface CreatorCampaignView {
  c: Campaign;
  app: CampaignApplication | null;
  videos: CampaignVideo[];
  availability: Availability;
  /** Comprometido de la bolsa (bolsa − libre), para la barra. */
  spent: number;
  creatorsIn: number;
  /** Dentro, pero lo libre de la bolsa no cubre su precio acordado: no puede subir otro borrador (#354). */
  budgetShort: boolean;
  isIn: boolean;
  /** Puede subir vídeos ahora (dentro, campaña en marcha y sin terminar). */
  canUpload: boolean;
  maxReached: boolean;
  overdue: boolean;
  /** Dentro y aún sin ningún vídeo que cuente para el plazo del primer vídeo. */
  firstVideoDue: boolean;
  /** Puede proponer o aceptar una contraoferta; si no, el motivo. */
  canPropose: boolean;
  reason?: string;
  platforms: { value: string; linked: boolean }[];
  ranges: Record<string, { minCents: number; maxCents: number; startCents: number; confirmed: boolean }>;
  /** Participa (dentro o con vídeos): ve el ranking de la campaña (#102). */
  participant: boolean;
}

/** Todo lo que necesita la ficha de campaña del creador, con las reglas de negocio fuera de la vista (#238). */
export async function creatorCampaignView(userId: string, id: string, creator: Creator | null, accounts: CreatorAccount[]): Promise<CreatorCampaignView | null> {
  const supabase = await createClient();
  const { data: c } = await supabase.rpc("creator_campaigns").eq("id", id).maybeSingle();
  if (!c) return null;
  const [{ data: app }, { data: videos }, params, avail] = await Promise.all([
    supabase.from("campaign_applications").select("*").eq("campaign_id", c.id).eq("creator_id", userId).maybeSingle(),
    supabase.from("campaign_videos").select("*").eq("campaign_id", c.id).eq("creator_id", userId).order("created_at", { ascending: false }),
    getPricingParams(),
    availabilityOf([c]),
  ]);
  const { availability, spent, free, creatorsIn } = avail.get(c.id)!;
  const mine = videos ?? [];
  const isIn = app?.status === "accepted";
  const running = (c.status === "approved" || c.status === "active") && availability !== "terminada";
  const maxReached = c.max_videos_per_creator != null && mine.filter((v) => countsForMax(v.status)).length >= c.max_videos_per_creator;
  const platforms = (c.platforms ?? ["tiktok"]).filter(isProductPlatform).map((p) => ({ value: p, linked: accounts.some((a) => a.platform === p && a.link_status === "linked") }));
  const ranges = Object.fromEntries(platforms.map((p) => [p.value, proposalRangeFor(accounts, creator?.audience_country, p.value, c, creator?.price_cents ?? null, params)]));

  let reason: string | undefined;
  if (creator?.review_status === "suspended") reason = SUSPENDED_TEXT;
  else if (creator?.review_status !== "approved") reason = "Tu perfil tiene que estar aprobado para proponer.";
  else if (availability !== "abierta" && !isIn) reason = availabilityReason(availability, c.end_date);
  return {
    c,
    app: app ?? null,
    videos: mine,
    availability,
    spent,
    creatorsIn,
    isIn,
    canUpload: isIn && running && creator?.review_status === "approved",
    maxReached,
    // Misma regla que el panel del artista, el admin y el aviso de plazo (#330): los rechazados y anulados no cuentan.
    overdue: isIn && !!app && isOverdue(app, mine),
    firstVideoDue: isIn && !!app?.deadline_at && !mine.some(countsForDeadline),
    budgetShort: isIn && c.budget_cents != null && free != null && (free <= 0 || free < (app?.agreed_cents ?? 0)),
    canPropose: !reason,
    reason,
    platforms,
    ranges,
    participant: isIn || mine.length > 0,
  };
}
