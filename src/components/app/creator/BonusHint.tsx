import { getCommissions } from "@/lib/config";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { bonusCents, bonusTargetViews } from "@/lib/bonus";
import { formatMoney, formatNumber } from "@/lib/pricing";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Objetivo y bonus posible de un creador en una campaña, antes de grabar (#289). Si ya está dentro, los fijados
 * al aceptar; si no, la estimación con su mediana de la cuenta vinculada y el precio que propondría.
 */
export async function BonusHint({ creatorId, platform, priceCents, fixed }: { creatorId: string; platform?: string | null; priceCents: number | null; fixed?: { target: number | null; cents: number | null } | null }) {
  const [com, flow] = await Promise.all([getCommissions(), getCampaignFlow()]);
  let target = fixed?.target ?? null;
  let cents = fixed?.cents ?? null;
  if (!fixed) {
    const { data: accounts } = await createAdminClient().from("creator_accounts").select("platform, link_status, median_views_30d").eq("creator_id", creatorId);
    const linked = (accounts ?? []).filter((a) => a.link_status === "linked" && (a.median_views_30d ?? 0) > 0);
    // La mediana de la red con la que propone (si no la tiene medida, no se estima con la de otra red).
    const median = (platform ? linked.find((a) => a.platform === platform) : (linked.find((a) => a.platform === "tiktok") ?? linked[0]))?.median_views_30d ?? null;
    target = bonusTargetViews(median, com.bonus_multiplier);
    cents = bonusCents(priceCents, com.bonus_pct_of_price);
  }
  if (!(com.bonus_pct_of_price > 0)) return null;
  // Ya dentro sin bonus fijado al aceptarle: no hay bonus en esta campaña.
  if (fixed && !fixed.target)
    return (
      <li className="flex items-center justify-between gap-3 py-2 text-white/70">
        <span>Bonus por rendimiento</span>
        <strong className="text-white">Sin bonus en esta campaña</strong>
      </li>
    );
  return (
    <li className="py-2 text-white/70">
      <div className="flex items-center justify-between gap-3">
        <span>Bonus por rendimiento</span>
        <strong className="text-brand">{cents ? `+${formatMoney(cents)} por vídeo` : `${com.bonus_pct_of_price} % del precio`}</strong>
      </div>
      <p className="mt-0.5 text-xs text-white/45">
        {target
          ? `Si un vídeo llega a ${formatNumber(target)} views a los ${flow.bonus_day} días (${com.bonus_multiplier}× tu media) y sigue publicado.${fixed ? "" : " Se fija al aceptarte."}`
          : `Vincula tu cuenta en Cuentas vinculadas: el objetivo es ${com.bonus_multiplier}× tu media de views, a los ${flow.bonus_day} días.`}{" "}
        Si no llega, cobras lo pactado igual.
      </p>
    </li>
  );
}
