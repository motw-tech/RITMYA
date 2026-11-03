/** Reparto de dinero de un vídeo: lo que propone el creador, lo que cobra y lo que paga el artista. Cliente y servidor. */
export interface Split {
  price_cents: number; // precio acordado con el creador
  creator_pct: number; // comisión que se descuenta al creador
  platform_pct: number; // comisión que se añade al artista
  creator_fee_cents: number;
  creator_net_cents: number; // lo que recibe el creador
  artist_fee_cents: number;
  artist_total_cents: number; // lo que paga el artista (sale de la bolsa)
  viralizamos_cents: number; // lo que se queda Viralizamos en total
}

export function split(priceCents: number, creatorPct: number, platformPct: number): Split {
  const creator_fee_cents = Math.round((priceCents * creatorPct) / 100);
  const artist_fee_cents = Math.round((priceCents * platformPct) / 100);
  return {
    price_cents: priceCents,
    creator_pct: creatorPct,
    platform_pct: platformPct,
    creator_fee_cents,
    creator_net_cents: priceCents - creator_fee_cents,
    artist_fee_cents,
    artist_total_cents: priceCents + artist_fee_cents,
    viralizamos_cents: creator_fee_cents + artist_fee_cents,
  };
}

/** Cuántos vídeos caben en la bolsa a un precio dado. */
export function videosInBudget(budgetCents: number | null, priceCents: number, platformPct: number): number | null {
  if (!budgetCents || !priceCents) return null;
  return Math.floor(budgetCents / split(priceCents, 0, platformPct).artist_total_cents);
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

/** Bolsa que ven los creadores: lo que paga el artista menos la comisión al artista. */
export function creatorFacingBudget(budgetCents: number | null, platformPct: number): number | null {
  if (budgetCents == null) return null;
  return Math.round(budgetCents / (1 + platformPct / 100));
}
