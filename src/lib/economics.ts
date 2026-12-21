/**
 * Reparto de dinero de un vídeo.
 * Modelo actual: el creador pide X y la bolsa de la campaña paga exactamente X (creatorPct = platformPct = 0).
 * Ritmya cobra aparte: % de servicio al artista en cada ingreso y % de gestión al creador al retirar.
 * `split` con porcentajes solo sirve para leer vídeos aprobados con el modelo antiguo (histórico); las campañas
 * nuevas no pasan por ningún cálculo de porcentaje por vídeo (#261).
 */
export interface Split {
  price_cents: number; // lo que pide y recibe el creador
  creator_pct: number;
  platform_pct: number;
  creator_fee_cents: number; // comisión sobre el precio del creador (la paga el artista)
  creator_net_cents: number; // = price_cents
  artist_fee_cents: number; // todo lo que va a Ritmya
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

/**
 * Importe de un vídeo, con la misma regla que la aprobación (función approve_video):
 * - pendiente: el precio acordado de la propuesta aceptada del mismo creador en la misma campaña (null si no la hay:
 *   ese vídeo no se puede aprobar);
 * - aprobado/anulado: el importe congelado al aprobar (lo que recibió el creador).
 * Nunca se usa el precio que el vídeo traía al subirse.
 */
export function videoPrice(
  video: { status: string; price_cents: number | null; application_id: string | null; campaign_id: string; creator_id: string },
  app: { id: string; status: string; agreed_cents: number | null; campaign_id: string; creator_id: string } | null | undefined,
): number | null {
  if (video.status === "approved" || video.status === "cancelled") return video.price_cents;
  if (!app || app.id !== video.application_id || app.campaign_id !== video.campaign_id || app.creator_id !== video.creator_id || app.status !== "accepted") return null;
  return app.agreed_cents;
}

/** Cuántos vídeos caben en la bolsa a un precio dado (cada vídeo descuenta exactamente su precio) (#261). */
export function videosInBudget(budgetCents: number | null, priceCents: number): number | null {
  if (!budgetCents || !priceCents) return null;
  return Math.floor(budgetCents / priceCents);
}

export const APPLICATION_STATUS: Record<string, { label: string; tone: string; light: string }> = {
  requested: { label: "Propuesta enviada", tone: "bg-warn/15 text-warn", light: "bg-warn/15 text-warn" },
  countered: { label: "Contraoferta", tone: "bg-brand/15 text-brand", light: "bg-brand-soft text-brand" },
  accepted: { label: "Dentro", tone: "bg-ok/15 text-ok", light: "bg-ok/15 text-ok" },
  rejected: { label: "Rechazado", tone: "bg-danger/15 text-danger", light: "bg-danger/15 text-danger" },
  withdrawn: { label: "Propuesta retirada", tone: "bg-white/10 text-white/60", light: "bg-border text-muted" },
  left: { label: "Dejó la campaña", tone: "bg-white/10 text-white/60", light: "bg-border text-muted" },
  removed: { label: "Dado de baja", tone: "bg-danger/15 text-danger", light: "bg-danger/15 text-danger" },
};

/**
 * Estado visible de una propuesta (#236): "withdrawn" es "Propuesta retirada" si nunca llegó a estar dentro (sin
 * precio acordado) y "Dejó la campaña" si estaba dentro.
 */
/** Prefijo de counter_note que pone el cierre de una campaña (trigger campaigns_on_status). */
const CANCELLED_PREFIX = "Campaña cancelada";
/** counter_note de las propuestas abiertas al terminar la campaña (trigger campaigns_on_status y admin). */
const FINISHED_PREFIX = "Campaña terminada";

/** Motivo de la cancelación a partir de counter_note («Campaña cancelada: motivo») o null si no lo hay (#349). */
export function cancellationReason(note: string | null | undefined): string | null {
  if (!note) return null;
  const rest = note.startsWith(CANCELLED_PREFIX) ? note.slice(CANCELLED_PREFIX.length).replace(/^\s*:\s*/, "") : note;
  return rest.trim() || null;
}

/**
 * Estado de la propuesta para el creador. Si la campaña se canceló, los que estaban dentro o negociando quedan fuera
 * con «Campaña cancelada», no como una baja o un rechazo por algo que hicieran (#349).
 */
export function applicationStatusOf(app: { status: string; agreed_cents: number | null; counter_note?: string | null }, campaignStatus?: string) {
  if (campaignStatus === "cancelled" && (app.status === "removed" || app.status === "rejected") && (app.counter_note ?? "").startsWith(CANCELLED_PREFIX)) {
    return { label: "Campaña cancelada", tone: "bg-white/10 text-white/70", light: "bg-border text-muted" };
  }
  // Igual al terminar: las propuestas abiertas y los aceptados sin vídeo se cierran con «Campaña terminada», no como
  // un rechazo o una baja.
  if (campaignStatus === "finished" && (app.status === "rejected" || app.status === "removed") && (app.counter_note ?? "").startsWith(FINISHED_PREFIX)) {
    return { label: "Campaña terminada", tone: "bg-white/10 text-white/70", light: "bg-border text-muted" };
  }
  // UI-11: si caducó la contraoferta no la «retiró» él.
  if (app.status === "withdrawn" && (app.counter_note ?? "").startsWith("No respondió a la contraoferta")) {
    return { label: "Contraoferta caducada", tone: "bg-white/10 text-white/60", light: "bg-border text-muted" };
  }
  const key = app.status === "withdrawn" && app.agreed_cents != null ? "left" : app.status;
  return APPLICATION_STATUS[key] ?? { label: app.status, tone: "bg-white/10 text-white/60", light: "bg-border text-muted" };
}

export const VIDEO_STATUS: Record<string, { label: string; tone: string; light: string }> = {
  submitted: { label: "En revisión", tone: "bg-warn/15 text-warn", light: "bg-warn/15 text-warn" },
  approved: { label: "Aprobado", tone: "bg-ok/15 text-ok", light: "bg-ok/15 text-ok" },
  changes_requested: { label: "Cambios pedidos", tone: "bg-brand/15 text-brand", light: "bg-brand-soft text-brand" },
  rejected: { label: "Rechazado", tone: "bg-danger/15 text-danger", light: "bg-danger/15 text-danger" },
  cancelled: { label: "Anulado", tone: "bg-white/10 text-white/60", light: "bg-border text-muted" },
  replaced: { label: "Sustituido por otra versión", tone: "bg-white/10 text-white/60", light: "bg-border text-muted" },
};

export const ORG_TX_LABEL: Record<string, string> = { deposit: "Ingreso", fee: "Servicio Ritmya", charge: "Vídeo aprobado", refund: "Devolución", adjustment: "Ajuste de Ritmya", service_fee: "Servicios contratados" };

/**
 * Etiqueta de un movimiento de la organización en la lista y en el CSV (#352): la anulación de un cargo (la haga la
 * organización con «Anular aprobación» o Ritmya) no es un ajuste de Ritmya, y un cargo de bonus no es un
 * vídeo aprobado. `earningKind` = tipo del movimiento del creador al que va ligado (earnings.kind).
 */
export function orgTxLabel(t: { kind: string; amount_cents: number; reversal_of?: string | null }, earningKind?: string | null): string {
  if (t.reversal_of) return earningKind === "bonus" ? "Anulación de premio o bonus" : "Anulación de cargo";
  // Los premios de la bolsa y los bonus por vídeo de campañas anteriores son movimientos «bonus» del creador.
  if (t.kind === "charge" && earningKind === "bonus") return "Premio o bonus";
  if (t.kind === "adjustment") return t.amount_cents >= 0 ? "Añadido por Ritmya" : "Retirado por Ritmya";
  return ORG_TX_LABEL[t.kind] ?? t.kind;
}

/** Bolsa que ven los creadores. Hoy la bolsa ya es neta (va íntegra a creadores); platformPct solo cuenta para campañas antiguas. */
export function creatorFacingBudget(budgetCents: number | null, platformPct = 0): number | null {
  if (budgetCents == null) return null;
  return platformPct ? Math.round(budgetCents * (1 - platformPct / 100)) : budgetCents;
}

/** Comisión de servicio al artista sobre un ingreso: 3.000 € al 20 % → fee 600 €, saldo 2.400 €. */
export function serviceFee(grossCents: number, servicePct: number): { fee_cents: number; net_cents: number } {
  const fee_cents = Math.round((Math.abs(grossCents) * servicePct) / 100);
  return { fee_cents, net_cents: Math.abs(grossCents) - fee_cents };
}

/** Comisión de gestión al creador al retirar: pide 200 € al 10 % → recibe 180 €. */
export function withdrawFee(grossCents: number, pct: number): { fee_cents: number; net_cents: number } {
  const fee_cents = Math.round((grossCents * pct) / 100);
  return { fee_cents, net_cents: grossCents - fee_cents };
}

/** "24 horas", "48 horas", "1 semana"… a partir de días. */
export function deliveryLabel(days: number): string {
  if (days <= 2) return `${days * 24} horas`;
  if (days === 7) return "1 semana";
  if (days === 14) return "2 semanas";
  if (days === 30) return "1 mes";
  return `${days} días`;
}

/**
 * Parte de la bolsa reservada para la bolsa de premios, con la misma regla que la función SQL campaign_prize_reserved:
 * solo si la campaña tiene bolsa y % de premios, ya publicada (aprobada, en marcha, en pausa o terminada) y sin repartir.
 */
export function prizeReservedCents(c: { budget_cents: number | null; prize_pool_pct?: number | null; prizes_settled_at?: string | null; status: string }): number {
  if (c.budget_cents == null || !c.prize_pool_pct || c.prize_pool_pct <= 0 || c.prizes_settled_at) return 0;
  if (!["approved", "active", "paused", "finished"].includes(c.status)) return 0;
  return Math.floor((c.budget_cents * Number(c.prize_pool_pct)) / 100);
}

/**
 * Sobreprecio al creador (reunión del 06/11/2026): las propuestas guardan lo que paga la bolsa (lo que ve el artista);
 * el creador ve y cobra su parte. `markupPct` es el de la propuesta (campaign_applications.markup_pct; 0 en las
 * anteriores). Mismo redondeo que creator_share_cents / artist_price_cents en SQL.
 */
export function creatorShareCents(artistCents: number, markupPct: number | null | undefined): number;
export function creatorShareCents(artistCents: number | null | undefined, markupPct: number | null | undefined): number | null;
export function creatorShareCents(artistCents: number | null | undefined, markupPct: number | null | undefined): number | null {
  if (artistCents == null) return null;
  return Math.round((artistCents * 100) / (100 + (Number(markupPct) || 0)));
}
export function artistPriceCents(creatorCents: number, markupPct: number | null | undefined): number {
  return Math.round((creatorCents * (100 + (Number(markupPct) || 0))) / 100);
}

/**
 * Lo que recibe el creador por un precio de la bolsa (11/11/2026): sin el sobreprecio de las propuestas antiguas y menos
 * la comisión de Ritmya (campaign_applications.creator_fee_pct). Mismo redondeo que creator_net_cents en SQL.
 */
export function creatorNetCents(priceCents: number, markupPct: number | null | undefined, feePct: number | null | undefined): number;
export function creatorNetCents(priceCents: number | null | undefined, markupPct: number | null | undefined, feePct: number | null | undefined): number | null;
export function creatorNetCents(priceCents: number | null | undefined, markupPct: number | null | undefined, feePct: number | null | undefined): number | null {
  const share = creatorShareCents(priceCents, markupPct);
  if (share == null) return null;
  return Math.round((share * (100 - (Number(feePct) || 0))) / 100);
}

/**
 * Propuesta tal como la ve el creador: importes sin el sobreprecio de Ritmya (su parte). `net_cents`: lo que le llega por
 * vídeo con el precio pactado (o, si aún no lo hay, el propuesto), ya sin la comisión de Ritmya (creator_fee_pct).
 */
export function toCreatorView<T extends { proposed_cents?: number | null; counter_cents?: number | null; agreed_cents?: number | null; markup_pct?: number | null; creator_fee_pct?: number | null }>(a: T): T & { net_cents: number | null } {
  return {
    ...a,
    proposed_cents: creatorShareCents(a.proposed_cents, a.markup_pct),
    counter_cents: creatorShareCents(a.counter_cents, a.markup_pct),
    agreed_cents: creatorShareCents(a.agreed_cents, a.markup_pct),
    net_cents: creatorNetCents(a.agreed_cents ?? a.proposed_cents ?? null, a.markup_pct, a.creator_fee_pct),
  };
}

/**
 * Vista del artista (reunión del 06/11/2026): ve lo que paga, con el % de servicio de su organización dentro, aunque por
 * dentro su saldo, la bolsa y los cargos van sin él (el servicio se descuenta al ingresar). Solo para enseñar importes:
 * 800 € de bolsa al 20 % se ven como 1.000 €. Lo que escribe el artista (bolsa, CPM, contraofertas…) se pasa a neto con
 * fromOrgGross antes de guardarlo.
 */
export function toOrgGross(netCents: number, servicePct: number | null | undefined): number;
export function toOrgGross(netCents: number | null | undefined, servicePct: number | null | undefined): number | null;
export function toOrgGross(netCents: number | null | undefined, servicePct: number | null | undefined): number | null {
  if (netCents == null) return null;
  const pct = Math.min(Math.max(Number(servicePct) || 0, 0), 90);
  // Redondeo simétrico (DIN-02 de Codex): un cargo y su anulación dan la misma cifra con distinto signo, sin céntimo suelto.
  return Math.sign(netCents) * Math.round((Math.abs(netCents) * 100) / (100 - pct));
}

/**
 * Varias partes netas pasadas a bruto de forma que sumen exactamente el bruto del total (DIN-03 de Codex: los puestos
 * de una bolsa de 156,25 € daban 78,13 + 46,88 + 31,25 = 156,26 €). El céntimo sobrante va a las partes con mayor resto.
 */
export function toOrgGrossParts(netParts: number[], servicePct: number | null | undefined): number[] {
  const total = toOrgGross(netParts.reduce((a, b) => a + b, 0), servicePct);
  const pct = Math.min(Math.max(Number(servicePct) || 0, 0), 90);
  const exact = netParts.map((n) => (n * 100) / (100 - pct));
  const out = exact.map((x) => Math.floor(x));
  let rest = total - out.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; rest > 0 && k < order.length; k++, rest--) out[order[k][1]] += 1;
  return out;
}
export function fromOrgGross(grossCents: number, servicePct: number | null | undefined): number {
  const pct = Math.min(Math.max(Number(servicePct) || 0, 0), 90);
  return Math.sign(grossCents) * Math.round((Math.abs(grossCents) * (100 - pct)) / 100);
}

/**
 * Lo que escribe el artista (en bruto) pasado a neto para guardarlo. Si coincide con lo que ya se le enseñaba del
 * valor guardado (`currentNetCents` en bruto), se conserva el guardado: así reenviar un formulario sin tocar un importe
 * no lo cambia por el redondeo de ida y vuelta.
 */
export function orgInputToNet(grossCents: number | null, currentNetCents: number | null | undefined, servicePct: number | null | undefined): number | null {
  if (grossCents == null) return null;
  if (currentNetCents != null && toOrgGross(currentNetCents, servicePct) === grossCents) return currentNetCents;
  return fromOrgGross(grossCents, servicePct);
}

/**
 * Precio por vídeo tal como lo ve el artista: el mismo que se descuenta de su presupuesto y de su saldo, «el % del total»
 * como todo lo demás (toOrgGross): propone 100 € → el artista ve 125 € con un 20 % (100 ÷ 0,80). Hasta el 05/12/2026
 * era el precio + el % (120 €) y al aprobar se descontaban 125 €: un 4,17 % más de lo que veía (auditoría de Joan).
 * Para propuestas, contraofertas, precio acordado, máximo por vídeo y CPM.
 */
export function toOrgPrice(netCents: number, servicePct: number | null | undefined): number;
export function toOrgPrice(netCents: number | null | undefined, servicePct: number | null | undefined): number | null;
export function toOrgPrice(netCents: number | null | undefined, servicePct: number | null | undefined): number | null {
  return toOrgGross(netCents, servicePct);
}
/**
 * Rango del creador (neto) como lo ve el artista: cada extremo con su % de servicio (toOrgPrice), sin redondear (1–20 €
 * netos con un 20 % son «de 1,25 a 25 €»: pruebas del 01/12/2026). El recomendado, el centro del rango al euro (la
 * contraoferta se escribe en euros enteros).
 */
export function toOrgRange(net: { minCents: number; maxCents: number }, servicePct: number | null | undefined): { minCents: number; maxCents: number; recommendedCents: number } {
  const minCents = toOrgPrice(net.minCents, servicePct);
  const maxCents = Math.max(minCents, toOrgPrice(net.maxCents, servicePct));
  return { minCents, maxCents, recommendedCents: Math.min(Math.floor(maxCents / 100) * 100, Math.max(Math.ceil(minCents / 100) * 100, Math.round((minCents + maxCents) / 200) * 100)) };
}
/** Contraoferta mínima del artista en euros enteros: el suelo del creador (1 €) con su % de servicio, hacia arriba. */
export function minOrgCounterEur(servicePct: number | null | undefined, floorNetCents = 100): number {
  return Math.max(1, Math.ceil(toOrgPrice(floorNetCents, servicePct) / 100));
}
/** Precio que escribe el artista (con su % dentro) pasado a neto: la vuelta de toOrgPrice (125 € → 100 € con un 20 %). */
export function fromOrgPrice(grossCents: number, servicePct: number | null | undefined): number {
  return fromOrgGross(grossCents, servicePct);
}
/**
 * Precio con céntimos que escribe el artista (contraoferta) pasado a neto de forma que, al enseñárselo otra vez
 * (toOrgPrice), salga lo mismo que escribió (A14b de la auditoría de Joan: 61,02 € daban 48,82 € netos, que se veían
 * como 61,03 €). Entre los netos cercanos se elige el que da exactamente lo escrito; si ninguno lo da (con un 20 % cada
 * céntimo neto son 1,25 céntimos brutos y hay importes que no existen), el más cercano y, a igual distancia, el menor
 * (nunca se cobra más de lo escrito).
 */
export function fromOrgPriceExact(grossCents: number, servicePct: number | null | undefined): number {
  const base = fromOrgPrice(grossCents, servicePct);
  let best = base;
  let bestDiff = Math.abs(toOrgPrice(base, servicePct) - grossCents);
  for (const n of [base - 2, base - 1, base + 1, base + 2]) {
    if (n < 0) continue;
    const g = toOrgPrice(n, servicePct);
    const diff = Math.abs(g - grossCents);
    if (diff < bestDiff || (diff === bestDiff && g < toOrgPrice(best, servicePct))) {
      best = n;
      bestDiff = diff;
    }
  }
  return best;
}
/** Precio que escribe el artista pasado a neto; reenviar sin tocarlo no lo cambia por el redondeo (como orgInputToNet). */
export function orgPriceInputToNet(grossCents: number | null, currentNetCents: number | null | undefined, servicePct: number | null | undefined): number | null {
  if (grossCents == null) return null;
  if (currentNetCents != null && toOrgPrice(currentNetCents, servicePct) === grossCents) return currentNetCents;
  return fromOrgPrice(grossCents, servicePct);
}
/** CPM tal como lo ve el artista: como un precio, con su % de servicio dentro. */
export function toOrgPriceCpm(netEur: number | null | undefined, servicePct: number | null | undefined): number | null {
  if (netEur == null) return null;
  return toOrgPrice(Math.round(Number(netEur) * 100), servicePct) / 100;
}
/** CPM que escribe el artista pasado a neto. */
export function orgPriceCpmToNet(grossEur: number | null, currentNetEur: number | null | undefined, servicePct: number | null | undefined): number | null {
  if (grossEur == null) return null;
  const net = orgPriceInputToNet(Math.round(grossEur * 100), currentNetEur == null ? null : Math.round(Number(currentNetEur) * 100), servicePct);
  return net == null ? null : net / 100;
}

/**
 * Barra del presupuesto de una campaña, igual para el artista y el creador. Todo en la moneda del artista (toOrgGross,
 * «el % del total»), también los premios: así «Quedan» cuadra con «Saldo y facturas» y con lo que se descuenta en cada
 * vídeo. Hasta el 05/12/2026 los premios iban en neto y los vídeos se escalaban × (total − premios) / (bolsa − premios):
 * en NOSVAMOSDEAQUÍ salían 485,13 € donde debían salir 478,75 € (auditoría de Joan).
 *
 * - `total`: lo que puso el artista. `prizes`: lo que ocupa la bolsa de premios en su presupuesto (50 € netos para los
 *   creadores, 62,50 € con un 20 %; `prizesNet` para enseñar lo que se reparte).
 * - `spent`: vídeos aprobados (gastado). `committed`: perfiles aceptados y vídeos en revisión, aún sin aprobar.
 * - `left` («Quedan»): solo baja al aprobar; `free` = left − committed, lo que aún se puede comprometer.
 * `usedVideosNet` es gastado + comprometido; `committedNet`, la parte comprometida (0 si no se distingue: entonces todo
 * cuenta como gastado, como en los avisos). Todo en céntimos y en neto (como en la base de datos).
 */
export function campaignBar(budgetNet: number | null | undefined, prizesNet: number, usedVideosNet: number, servicePct: number | null | undefined, committedNet = 0) {
  if (budgetNet == null || budgetNet <= 0) return null;
  const prizesN = Math.min(budgetNet, Math.max(0, prizesNet));
  const committedN = Math.max(0, Math.min(committedNet, usedVideosNet));
  const spentN = Math.max(0, usedVideosNet - committedN);
  const total = toOrgGross(budgetNet, servicePct);
  const prizes = toOrgGross(prizesN, servicePct);
  const leftN = Math.max(0, budgetNet - prizesN - spentN);
  const left = toOrgGross(leftN, servicePct);
  const spent = Math.max(0, total - prizes - left);
  const freeN = Math.max(0, leftN - committedN);
  const free = toOrgGross(freeN, servicePct);
  const committed = Math.max(0, left - free);
  const used = total - free;
  return {
    total, prizes, prizesNet: prizesN, spent, committed, left, free, used,
    pct: total > 0 ? Math.round((used / total) * 100) : 0,
    prizesPct: total > 0 ? Math.round((prizes / total) * 100) : 0,
  };
}

/**
 * «Quedan» de la barra en neto con los datos de campaign_budget: presupuesto − premios reservados − aprobados (pagados o
 * por pagar al publicarse). Lo comprometido (aceptados sin vídeo, en revisión, bonus reservados) no lo baja. null sin
 * presupuesto.
 */
export function campaignLeftNet(b: { budget_cents: number | null; spent_cents: number; unpaid_cents?: number; prize_reserved_cents?: number }): number | null {
  if (b.budget_cents == null) return null;
  return Math.max(0, b.budget_cents - (b.prize_reserved_cents ?? 0) - b.spent_cents - (b.unpaid_cents ?? 0));
}

/** CPM (€ por 1.000 views, dos decimales) tal como lo ve el artista: con el % de servicio dentro. */
export function toOrgGrossCpm(netEur: number | null | undefined, servicePct: number | null | undefined): number | null {
  if (netEur == null) return null;
  return toOrgGross(Math.round(Number(netEur) * 100), servicePct) / 100;
}

/** CPM que escribe el artista (en bruto) pasado a neto, con la misma regla que orgInputToNet. */
export function orgCpmToNet(grossEur: number | null, currentNetEur: number | null | undefined, servicePct: number | null | undefined): number | null {
  if (grossEur == null) return null;
  const net = orgInputToNet(Math.round(grossEur * 100), currentNetEur == null ? null : Math.round(Number(currentNetEur) * 100), servicePct);
  return net == null ? null : net / 100;
}

/**
 * «Gastado» de una campaña como lo ve el artista (pregunta 3 de Codex, 21/12/2026): cada cargo (vídeo, bonus, premio y
 * sus anulaciones) se pasa a bruto y se redondea por separado, y luego se suma. Es la misma regla que Saldo y facturas
 * (orgTxShownCents), así que las tres cifras cuadran al céntimo. Antes se convertía la suma de netos y podía diferir unos
 * céntimos (3 vídeos de 33,33 € netos al 20 %: 124,98 € en Saldo y 124,99 € en la campaña).
 */
export function campaignSpentShownCents(txs: { budget_used_cents: number | null }[], servicePct: number | null | undefined): number {
  return txs.reduce((sum, t) => sum + (t.budget_used_cents ? toOrgGross(t.budget_used_cents, servicePct) : 0), 0);
}

/**
 * Importe de un movimiento de la organización tal como lo ve el artista, o null si no se le enseña: los ingresos (y
 * sus anulaciones) por lo que se pagó; el servicio de Ritmya (y su anulación) no se enseña; el resto (vídeos, premios,
 * ajustes, devoluciones y servicios contratados, que se cobran en neto: charge_campaign_service_fee) en bruto. `reversedKind` = tipo del movimiento que anula (si es una anulación).
 */
export function orgTxShownCents(t: { kind: string; amount_cents: number; reversal_of?: string | null }, reversedKind: string | null | undefined, servicePct: number | null | undefined): number | null {
  const kind = t.reversal_of ? reversedKind ?? t.kind : t.kind;
  if (t.kind === "fee" || kind === "fee") return null;
  if (kind === "deposit") return t.amount_cents;
  return toOrgGross(t.amount_cents, servicePct);
}

/**
 * Saldo de la organización como lo ve el artista sin recalcularlo con el % actual (AD10 de la auditoría de Joan: al bajar
 * el % de la organización del 20 al 15 %, el saldo de GOLD MUSIC pasaba de 3.172,91 a 2.986,27 € sin ningún movimiento).
 *  · `balance`: la suma de lo que enseña cada movimiento (orgTxShownCents): los ingresos por lo que se pagó y cada cargo
 *    con el % de su campaña. Con un % que no cambia es lo mismo que pasar el saldo neto a bruto.
 *  · `paidInPct`: el % con que se ingresó el saldo (servicio cobrado ÷ ingresos); sin ingresos, `orgPct`. Con él se pasan
 *    a bruto lo que no es de ninguna campaña (ajustes sin campaña, saldo libre y reservado, crédito).
 * `pctOf(campaignId)`: el % de cada campaña (campaign_service).
 */
/**
 * Saldo libre como lo ve el artista (DIN-01 de Codex): su saldo (orgBalanceShown) menos lo reservado por cada campaña,
 * cada reserva pasada a bruto con el % de SU campaña. Sin % de una campaña, con el del saldo ingresado.
 */
export function orgFreeShown(
  balanceShown: number,
  reserved: { campaign_id: string; reserved_cents: number }[],
  pctOf: (campaignId: string) => number | null | undefined,
  paidInPct: number,
): number {
  let reservedShown = 0;
  for (const r of reserved) if (r.reserved_cents > 0) reservedShown += toOrgGross(r.reserved_cents, pctOf(r.campaign_id) ?? paidInPct);
  return balanceShown - reservedShown;
}

export function orgBalanceShown(
  txs: { id: string; kind: string; amount_cents: number; reversal_of?: string | null; campaign_id?: string | null }[],
  pctOf: (campaignId: string) => number | null | undefined,
  orgPct: number | null | undefined,
): { balance: number; paidInPct: number } {
  const kindById = new Map(txs.map((t) => [t.id, t.kind] as const));
  const kindOf = (t: (typeof txs)[number]) => (t.reversal_of ? kindById.get(t.reversal_of) ?? t.kind : t.kind);
  let deposits = 0;
  let fees = 0;
  for (const t of txs) {
    const k = kindOf(t);
    if (k === "deposit") deposits += t.amount_cents;
    else if (k === "fee") fees += t.amount_cents;
  }
  const paidInPct = deposits > 0 ? Math.min(90, Math.max(0, (-fees / deposits) * 100)) : Math.min(90, Math.max(0, Number(orgPct) || 0));
  let balance = 0;
  for (const t of txs) {
    const shown = orgTxShownCents(t, t.reversal_of ? kindById.get(t.reversal_of) ?? null : null, (t.campaign_id ? pctOf(t.campaign_id) : null) ?? paidInPct);
    if (shown != null) balance += shown;
  }
  return { balance, paidInPct };
}
