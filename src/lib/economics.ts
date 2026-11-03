/**
 * Reparto de dinero de un vídeo. El creador pide X y RECIBE X (no ve comisiones).
 * Viralizamos cobra al artista: creatorPct % sobre X ("encima" del precio) + platformPct % del total.
 * total = X·(1 + creatorPct) / (1 − platformPct). Cliente y servidor.
 */
export interface Split {
  price_cents: number; // lo que pide y recibe el creador
  creator_pct: number;
  platform_pct: number;
  creator_fee_cents: number; // comisión sobre el precio del creador (la paga el artista)
  creator_net_cents: number; // = price_cents
  artist_fee_cents: number; // todo lo que va a Viralizamos
  artist_total_cents: number; // lo que paga el artista (sale de la bolsa)
  viralizamos_cents: number; // = artist_fee_cents
  pool_cost_cents: number; // lo que consume de la "bolsa para creadores" (X + creatorPct %)
}

export function split(priceCents: number, creatorPct: number, platformPct: number): Split {
  const creator_fee_cents = Math.round((priceCents * creatorPct) / 100);
  const pool_cost_cents = priceCents + creator_fee_cents;
  const artist_total_cents = platformPct >= 100 ? pool_cost_cents : Math.round(pool_cost_cents / (1 - platformPct / 100));
  const artist_fee_cents = artist_total_cents - priceCents;
  return { price_cents: priceCents, creator_pct: creatorPct, platform_pct: platformPct, creator_fee_cents, creator_net_cents: priceCents, artist_fee_cents, artist_total_cents, viralizamos_cents: artist_fee_cents, pool_cost_cents };
}

/** Cuántos vídeos caben en la bolsa a un precio dado. */
export function videosInBudget(budgetCents: number | null, priceCents: number, creatorPct: number, platformPct: number): number | null {
  if (!budgetCents || !priceCents) return null;
  return Math.floor(budgetCents / split(priceCents, creatorPct, platformPct).artist_total_cents);
}

export const APPLICATION_STATUS: Record<string, { label: string; tone: string; light: string }> = {
  requested: { label: "Propuesta enviada", tone: "bg-warn/15 text-warn", light: "bg-warn/15 text-warn" },
  countered: { label: "Contraoferta", tone: "bg-brand/15 text-brand", light: "bg-brand-soft text-brand" },
  accepted: { label: "Dentro", tone: "bg-ok/15 text-ok", light: "bg-ok/15 text-ok" },
  rejected: { label: "Rechazado", tone: "bg-danger/15 text-danger", light: "bg-danger/15 text-danger" },
  withdrawn: { label: "Dejó la campaña", tone: "bg-white/10 text-white/60", light: "bg-border text-muted" },
  removed: { label: "Dado de baja", tone: "bg-danger/15 text-danger", light: "bg-danger/15 text-danger" },
};

export const VIDEO_STATUS: Record<string, { label: string; tone: string; light: string }> = {
  submitted: { label: "En revisión", tone: "bg-warn/15 text-warn", light: "bg-warn/15 text-warn" },
  approved: { label: "Aprobado", tone: "bg-ok/15 text-ok", light: "bg-ok/15 text-ok" },
  changes_requested: { label: "Cambios pedidos", tone: "bg-brand/15 text-brand", light: "bg-brand-soft text-brand" },
  rejected: { label: "Rechazado", tone: "bg-danger/15 text-danger", light: "bg-danger/15 text-danger" },
};

export const ORG_TX_LABEL: Record<string, string> = { deposit: "Ingreso", charge: "Cargo por vídeo", refund: "Devolución", adjustment: "Ajuste de Viralizamos" };

/** Bolsa que ven los creadores: lo que paga el artista menos el % de Viralizamos (2.500 € con 20 % → 2.000 €). */
export function creatorFacingBudget(budgetCents: number | null, platformPct: number): number | null {
  if (budgetCents == null) return null;
  return Math.round(budgetCents * (1 - platformPct / 100));
}

/** "24 horas", "48 horas", "1 semana"… a partir de días. */
export function deliveryLabel(days: number): string {
  if (days <= 2) return `${days * 24} horas`;
  if (days === 7) return "1 semana";
  if (days === 14) return "2 semanas";
  if (days === 30) return "1 mes";
  return `${days} días`;
}
