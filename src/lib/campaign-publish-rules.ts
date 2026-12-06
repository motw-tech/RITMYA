import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { campaignRulesProblems, firstProblem } from "@/lib/campaign-form";
import { campaignServicePct } from "@/lib/campaign-service";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { toOrgGross } from "@/lib/economics";

/**
 * Reglas para publicar una campaña normal (A4 de la auditoría de Joan, 06/12/2026): sound de TikTok, artista, canción
 * y el presupuesto mínimo de Parámetros (min_budget_eur, en lo que ve el artista: neto ÷ (1 − % de la campaña)). Las
 * comprueban todas las puertas de publicación: el admin (aprobarla o enviarla a la organización), «Publicar» de una
 * propuesta de la organización y la aprobación de la organización. Las de macroinfluencers no (otro flujo). null si se
 * puede publicar; si no, el primer problema.
 */
export async function publishRulesProblem(c: { id: string; org_id: string; kind?: string | null; sound_url: string | null; artist_name: string | null; song_title: string | null; budget_cents: number | null }): Promise<string | null> {
  if (c.kind === "macro") return null;
  const flow = await getCampaignFlow();
  let gross: number | null = null;
  if (c.budget_cents != null) {
    const pct = await campaignServicePct(c.id, async () => {
      const { data } = await createAdminClient().from("organizations").select("service_pct").eq("id", c.org_id).maybeSingle();
      return Number(data?.service_pct ?? 0) || 0;
    });
    // Un céntimo de margen por el redondeo de ida y vuelta (500 € en bruto → neto → bruto).
    gross = (toOrgGross(c.budget_cents, pct) + 1) / 100;
  }
  return firstProblem(campaignRulesProblems({ sound_url: c.sound_url, artist_name: c.artist_name, song_title: c.song_title, budget_eur: gross }, { minBudgetEur: flow.min_budget_eur, requireBudget: true }));
}
