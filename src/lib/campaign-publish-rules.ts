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

export type BillingStatus = { fiscal: boolean; paid: boolean; contract: boolean; can_publish: boolean; fiscal_due_at: string | null; fiscal_overdue: boolean };

/** Estado de facturación de una organización (org_billing_status). Lanza si falla. */
export async function orgBillingStatus(orgId: string): Promise<BillingStatus> {
  const { data, error } = await createAdminClient().rpc("org_billing_status", { p_org: orgId });
  if (error) throw error;
  return data as unknown as BillingStatus;
}

/** El motivo por el que no se puede publicar, según el estado de facturación; null si se puede. */
export function billingProblemText(b: Pick<BillingStatus, "fiscal" | "paid" | "contract">, who: "admin" | "org"): string | null {
  if (b.fiscal && (b.paid || b.contract)) return null;
  if (who === "admin") {
    if (!b.fiscal) return "La organización no tiene completos sus datos fiscales (razón social, NIF y dirección): no se puede publicar hasta que los rellene.";
    return "La organización no tiene ninguna factura pagada ni contrato firmado: registra su ingreso o la fecha del contrato en su ficha antes de publicar.";
  }
  if (!b.fiscal) return "Antes de publicar, completa vuestros datos fiscales en «Organización».";
  return "Antes de publicar necesitamos vuestro primer pago (o un contrato firmado con Ritmya): añade saldo en «Saldo y facturas» o escríbenos.";
}

/**
 * A17 de la auditoría de Joan (06/12/2026): ninguna campaña se publica sin los datos fiscales de la organización y una
 * factura pagada (o un ingreso) o un contrato firmado. Lo comprueban las mismas puertas que publishRulesProblem.
 */
export async function billingPublishProblem(orgId: string, who: "admin" | "org"): Promise<string | null> {
  let b: BillingStatus;
  try {
    b = await orgBillingStatus(orgId);
  } catch {
    return "No se ha podido comprobar la facturación de la organización. Inténtalo de nuevo.";
  }
  return billingProblemText(b, who);
}

/** «500 €», «1.000 €». */
const eurPlain = (eur: number) => `${new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2, useGrouping: true }).format(eur)} €`;

/**
 * A4b de la auditoría de Joan: una campaña normal no se envía a revisión sin presupuesto (como mínimo min_budget_eur, en
 * lo que ve el artista: neto ÷ (1 − % de la campaña)) («Se envió una sin presupuesto ("Sin tope")…»). La fecha no se
 * exige: al publicarla sin fecha, campaigns_one_month pone inicio = hoy y fin = un mes después. `budgetNetCents` en
 * neto, como se guarda. La base de datos vuelve a comprobar el presupuesto. null si se puede enviar.
 */
export function sendToReviewProblem(c: { budgetNetCents: number | null | undefined }, pct: number, minBudgetEur: number): { field: "budget_eur"; error: string } | null {
  if (c.budgetNetCents == null) return { field: "budget_eur", error: minBudgetEur > 0 ? `Escribe el presupuesto: mínimo ${eurPlain(minBudgetEur)}.` : "Escribe el presupuesto de la campaña." };
  // Un céntimo de margen por el redondeo de ida y vuelta (500 € en bruto → neto → bruto), como publishRulesProblem.
  if (minBudgetEur > 0 && toOrgGross(c.budgetNetCents, pct) + 1 < minBudgetEur * 100) return { field: "budget_eur", error: `El presupuesto mínimo de una campaña es ${eurPlain(minBudgetEur)}.` };
  return null;
}

/** A13: TikTok no ha abierto el enlace corto del sound (vm.tiktok.com) al guardar la campaña: se guarda tal cual y se avisa. */
export const SOUND_NOT_RESOLVED = "No hemos podido abrir el enlace corto del sound (vm.tiktok.com): lo hemos guardado tal cual. Si puedes, pega el enlace completo del sound (tiktok.com/music/…).";
