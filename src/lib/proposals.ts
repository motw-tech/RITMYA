/**
 * Propuestas comerciales (Admin → Propuestas, 10/11/2026): cálculo de líneas, descuentos y total, y lo que incluye el
 * presupuesto de campaña (views estimadas y premios). Sin dependencias de servidor: lo usan el formulario (en vivo),
 * la acción que guarda (que vuelve a calcular) y la página pública.
 *
 * - Línea «budget»: el presupuesto de campaña, en bruto (lo que paga el artista, con nuestro servicio dentro).
 * - Línea «service»: un servicio de Ritmya (pack completo, crear el trend o revisar perfiles y aprobar contenido).
 * - Línea «custom»: cualquier otro concepto con su precio.
 * Cada línea puede llevar un descuento en % o en €, y la propuesta otro sobre el total.
 * El descuento sobre el presupuesto es comercial: la campaña conserva su presupuesto entero (views y premios se
 * calculan con él) y la diferencia la pone Ritmya.
 */
import { ARTIST_SERVICE_OPTIONS, type ServicePrices } from "@/lib/campaign-services";
import { estimatedViews, formatMoney } from "@/lib/pricing";
import { madridYmd } from "@/lib/dates";

export type DiscountKind = "pct" | "eur";
/** Descuento: `value` es un % (0–100) si `kind` = "pct" y céntimos si "eur". */
export interface Discount {
  kind: DiscountKind;
  value: number;
}

export const PROPOSAL_SERVICE_KEYS = ["all", "trend", "profiles"] as const;
export type ProposalServiceKey = (typeof PROPOSAL_SERVICE_KEYS)[number];

export interface ProposalLine {
  kind: "budget" | "service" | "custom";
  /** Servicio de Ritmya (solo en las líneas «service»). */
  service?: ProposalServiceKey;
  label: string;
  /** Texto corto que explica la línea en la propuesta. */
  detail?: string;
  unit_cents: number;
  /** Precio por separado (pack completo: crear el trend + revisar perfiles y aprobar contenido), si es mayor. */
  list_cents?: number;
  qty: number;
  discount: Discount | null;
}

export interface ComputedLine extends ProposalLine {
  subtotal_cents: number;
  discount_cents: number;
  total_cents: number;
  /** Lo que ahorra el pack frente a contratar sus servicios por separado. */
  list_saving_cents: number;
}

export interface ProposalTotals {
  lines: ComputedLine[];
  /** Suma de las líneas ya con su descuento. */
  subtotal_cents: number;
  /** Suma de los descuentos de cada línea. */
  line_discounts_cents: number;
  /** Descuento sobre el total. */
  discount_cents: number;
  total_cents: number;
  /** IVA (VAT_PCT) sobre el total y total con IVA. */
  vat_cents: number;
  total_with_vat_cents: number;
  /** Lo que se habría pagado sin ningún descuento (con el pack a su precio). */
  gross_cents: number;
  /** Todo lo que se ahorra: descuentos y pack frente a sus servicios por separado. */
  savings_cents: number;
  /** Presupuesto de campaña (bruto, sin descuentos): de aquí salen las views y los premios. */
  budget_cents: number;
  prizes_cents: number;
  views: { min: number; max: number } | null;
}

/** IVA de las propuestas (los precios se escriben sin IVA). */
export const VAT_PCT = 21;

const int = (n: number) => (Number.isFinite(n) ? Math.round(n) : 0);
const clampPct = (v: number) => Math.min(100, Math.max(0, Number.isFinite(v) ? v : 0));

/** Céntimos que descuenta `d` de un importe (nunca más que el importe ni menos de 0). */
export function discountCents(amountCents: number, d: Discount | null | undefined): number {
  if (!d || amountCents <= 0) return 0;
  const raw = d.kind === "pct" ? Math.round((amountCents * clampPct(d.value)) / 100) : int(d.value);
  return Math.min(amountCents, Math.max(0, raw));
}

/** Líneas con su subtotal, descuento y total; el descuento general; el total; y lo que incluye el presupuesto. */
/** Tope de los premios por campaña (docs/precios-y-comisiones.md: 5 % del total, máximo 150 €). */
export const PROPOSAL_PRIZE_CAP_CENTS = 15000;

/**
 * Totales de la propuesta. El presupuesto de campaña va entero a la campaña: los descuentos salen de nuestro margen
 * (ritmyaMarginCents). Los premios, su % con el tope de 150 € (auditoría 14/11/2026).
 */
export function computeProposal(
  lines: readonly ProposalLine[],
  discount: Discount | null | undefined,
  prizePct: number,
  prizeCapCents: number = PROPOSAL_PRIZE_CAP_CENTS,
): ProposalTotals {
  const computed = lines.map((l): ComputedLine => {
    const subtotal = Math.max(0, int(l.unit_cents)) * Math.max(0, int(l.qty));
    const d = discountCents(subtotal, l.discount);
    const listSaving = l.list_cents && l.list_cents > l.unit_cents ? (int(l.list_cents) - Math.max(0, int(l.unit_cents))) * Math.max(0, int(l.qty)) : 0;
    return { ...l, subtotal_cents: subtotal, discount_cents: d, total_cents: subtotal - d, list_saving_cents: listSaving };
  });
  const gross = computed.reduce((s, l) => s + l.subtotal_cents, 0);
  const lineDiscounts = computed.reduce((s, l) => s + l.discount_cents, 0);
  const subtotal = gross - lineDiscounts;
  const general = discountCents(subtotal, discount);
  const total = subtotal - general;
  const vat = Math.round((total * VAT_PCT) / 100);
  const listSavings = computed.reduce((s, l) => s + l.list_saving_cents, 0);
  const budget = computed.filter((l) => l.kind === "budget").reduce((s, l) => s + l.subtotal_cents, 0);
  // floor, como la reserva de premios en SQL (campaign_prize_reserved).
  const prizes = Math.min(Math.floor((budget * clampPct(prizePct)) / 100), Math.max(0, int(prizeCapCents)));
  return {
    lines: computed,
    subtotal_cents: subtotal,
    line_discounts_cents: lineDiscounts,
    discount_cents: general,
    total_cents: total,
    vat_cents: vat,
    total_with_vat_cents: total + vat,
    gross_cents: gross,
    savings_cents: gross - total + listSavings,
    budget_cents: budget,
    prizes_cents: prizes,
    views: estimatedViews(budget || null),
  };
}

/**
 * Lo que le queda a Ritmya (solo para el admin): lo que paga el cliente menos lo que va a creadores y premios
 * (el presupuesto menos nuestro servicio). Negativo: los descuentos se comen más que nuestro margen.
 */
export function ritmyaMarginCents(t: Pick<ProposalTotals, "total_cents" | "budget_cents">, servicePct: number): number {
  const toCreators = Math.round((t.budget_cents * (100 - Math.min(90, Math.max(0, servicePct)))) / 100);
  return t.total_cents - toCreators;
}

/** Precio en céntimos de un servicio de Ritmya («profiles» = revisar perfiles y aprobar contenido, review_fee). */
export function servicePriceCents(prices: ServicePrices, key: ProposalServiceKey): number {
  const eur = key === "all" ? prices.all_fee : key === "trend" ? prices.trend_fee : prices.review_fee;
  return Math.round((Number(eur) || 0) * 100);
}

/** Nombre y explicación de un servicio, como los ve el artista al crear una campaña. */
export function serviceLine(prices: ServicePrices, key: ProposalServiceKey, discount: Discount | null = null): ProposalLine {
  const o = ARTIST_SERVICE_OPTIONS.find((x) => x.key === key)!;
  const label = key === "all" ? "Pack completo" : o.label;
  const detail = key === "all" ? "Creamos el trend, revisamos los perfiles y aprobamos el contenido. Vosotros solo veis los resultados." : o.help;
  const unit = servicePriceCents(prices, key);
  // Pack: lo que costarían por separado sus dos servicios (crear el trend + revisar perfiles y aprobar contenido).
  const list = key === "all" ? servicePriceCents(prices, "trend") + servicePriceCents(prices, "profiles") : 0;
  return { kind: "service", service: key, label, detail, unit_cents: unit, ...(list > unit ? { list_cents: list } : {}), qty: 1, discount };
}

/**
 * Al editar una propuesta, el servicio guardado conserva su precio (migración 20261110160000: si después cambian los
 * precios en Ajustes, la propuesta no cambia). Solo se recalcula si se elige otro servicio.
 */
export function keepSavedServicePrice(lines: ProposalLine[], saved: ProposalLine[] | null | undefined): ProposalLine[] {
  const old = (saved ?? []).find((l) => l.kind === "service");
  if (!old) return lines;
  return lines.map((l) => {
    if (l.kind !== "service" || l.service !== old.service) return l;
    const { list_cents: _drop, ...rest } = l;
    void _drop;
    return { ...rest, unit_cents: old.unit_cents, ...(old.list_cents != null ? { list_cents: old.list_cents } : {}) };
  });
}

/** Tope de la bolsa de premios en céntimos a partir de Ajustes (prize_pool_max_eur; 0 = sin tope). */
export const prizeCapFromConfig = (maxEur: number | null | undefined): number => (Number(maxEur) > 0 ? Math.round(Number(maxEur) * 100) : Number.MAX_SAFE_INTEGER);

/** «1.150 € + IVA (1.391,50 € con IVA)»: el total en correos y avisos. */
export function proposalTotalText(totalCents: number): string {
  return `${formatMoney(totalCents)} + IVA (${formatMoney(totalCents + Math.round((totalCents * VAT_PCT) / 100))} con IVA)`;
}

/** % que ahorra una línea frente a su precio por separado (pack de 150 € frente a 200 € → 25), o null. */
export function listDiscountPct(l: Pick<ProposalLine, "unit_cents" | "list_cents">): number | null {
  if (!l.list_cents || l.list_cents <= l.unit_cents) return null;
  return Math.round(((l.list_cents - l.unit_cents) * 100) / l.list_cents);
}

export const BUDGET_LINE_LABEL = "Presupuesto de campaña";

export function budgetLine(cents: number, discount: Discount | null = null): ProposalLine {
  return { kind: "budget", label: BUDGET_LINE_LABEL, detail: "Lo que se invierte en vídeos de creadores de TikTok, con la gestión de Ritmya incluida.", unit_cents: Math.max(0, int(cents)), qty: 1, discount };
}

/* ---------- Formulario ---------- */

/** Descuento tal como se escribe en el formulario: % o euros (no céntimos). */
export type DraftDiscount = { kind: DiscountKind; value: number } | null;

export interface DraftExtra {
  label: string;
  unit_eur: number;
  qty: number;
  discount: DraftDiscount;
}

/** Lo que se escribe en el formulario de la propuesta (importes en euros). */
export interface ProposalDraft {
  budget_eur: number | null;
  budget_discount: DraftDiscount;
  service: ProposalServiceKey | "none";
  service_discount: DraftDiscount;
  extras: DraftExtra[];
  discount: DraftDiscount;
}

const eurToCents = (eur: number) => Math.round((Number(eur) || 0) * 100);

/** Descuento del formulario a céntimos (o null si no descuenta nada). */
export function draftDiscount(d: DraftDiscount | undefined): Discount | null {
  if (!d || !Number.isFinite(d.value) || d.value <= 0) return null;
  return d.kind === "pct" ? { kind: "pct", value: Math.min(100, d.value) } : { kind: "eur", value: eurToCents(d.value) };
}

/** Líneas de la propuesta a partir del formulario y los precios vigentes de los servicios. */
export function draftLines(d: ProposalDraft, prices: ServicePrices): ProposalLine[] {
  const out: ProposalLine[] = [];
  if (d.budget_eur && d.budget_eur > 0) out.push(budgetLine(eurToCents(d.budget_eur), draftDiscount(d.budget_discount)));
  if (d.service !== "none") out.push(serviceLine(prices, d.service, draftDiscount(d.service_discount)));
  for (const x of d.extras) {
    const label = x.label.trim();
    if (!label) continue;
    out.push({ kind: "custom", label, unit_cents: Math.max(0, eurToCents(x.unit_eur)), qty: Math.max(1, Math.round(x.qty) || 1), discount: draftDiscount(x.discount) });
  }
  return out;
}

const toDraftDiscount = (d: Discount | null): DraftDiscount => (d ? { kind: d.kind, value: d.kind === "pct" ? d.value : d.value / 100 } : null);

/** Formulario a partir de una propuesta guardada (para editarla). */
export function draftFromSaved(lines: readonly ProposalLine[], general: Discount | null): ProposalDraft {
  const budget = lines.find((l) => l.kind === "budget");
  const service = lines.find((l) => l.kind === "service" && l.service);
  return {
    budget_eur: budget ? budget.unit_cents / 100 : null,
    budget_discount: toDraftDiscount(budget?.discount ?? null),
    service: service?.service ?? "none",
    service_discount: toDraftDiscount(service?.discount ?? null),
    extras: lines.filter((l) => l.kind === "custom").map((l) => ({ label: l.label, unit_eur: l.unit_cents / 100, qty: l.qty, discount: toDraftDiscount(l.discount) })),
    discount: toDraftDiscount(general),
  };
}

/* ---------- Enlace ---------- */

/** «Sello Demo, S.L.» → «sello-demo-sl»: minúsculas, sin acentos, palabras con guiones, 40 caracteres como mucho. */
export function slugify(text: string, max = 40): string {
  const s = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return s.slice(0, max).replace(/-+$/, "");
}

/**
 * Enlace de una propuesta (10/11/2026): solo el nombre de la empresa o, si no hay, de la persona
 * («/propuesta/sello-demo», «/propuesta/laura-gomez»). Sin nombre aprovechable: «propuesta».
 */
export function proposalSlug(name: string): string {
  return slugify(name) || "propuesta";
}

/**
 * Enlace de una propuesta (auditoría 14/11/2026): el nombre y una parte aleatoria de 10 caracteres («alo-k3x9p2q8m7»),
 * para que no se pueda adivinar probando nombres. Base 36 con crypto: ~51 bits.
 */
export function proposalToken(base: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  let rand = Array.from(bytes, (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
  // Siempre con alguna cifra: así un enlace aleatorio no se confunde con un nombre cuya última palabra tenga 10 letras
  // («sello-recordings»), que es como la migración del 14/11 reconoce los enlaces viejos.
  if (!/[0-9]/.test(rand)) rand = rand.slice(0, 9) + String(bytes[9] % 10);
  return `${base}-${rand}`;
}

/** El enlace libre: el nombre tal cual o, si ya lo usa otra propuesta, con -2, -3… («alo», «alo-2»). Ya no se usa para las nuevas. */
export function freeSlug(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** Forma válida de un enlace: letras, cifras y guiones sueltos. Igual que el check de la tabla. */
export const PROPOSAL_TOKEN_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/* ---------- Estado ---------- */

export type ProposalStatus = "draft" | "sent" | "accepted" | "expired";

export const PROPOSAL_STATUS: Record<ProposalStatus, { label: string; tone: string }> = {
  draft: { label: "Borrador", tone: "bg-border text-muted" },
  sent: { label: "Enviada", tone: "bg-brand/15 text-brand" },
  accepted: { label: "Aceptada", tone: "bg-ok/15 text-ok" },
  expired: { label: "Caducada", tone: "bg-danger/15 text-danger" },
};

/** Estado visible: «Caducada» si pasó la validez sin aceptarla (`today` en AAAA-MM-DD, hora de Madrid). */
export function proposalStatus(p: { status: string; valid_until: string }, today: string): ProposalStatus {
  if (p.status === "accepted") return "accepted";
  if (p.valid_until < today) return "expired";
  return p.status === "sent" ? "sent" : "draft";
}

/** Hoy en Madrid, AAAA-MM-DD. */
export const todayMadrid = (now = new Date()): string => madridYmd(now);

/** Fecha AAAA-MM-DD sumando días a otra. */
export function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/* ---------- Lectura de lo guardado ---------- */

function readDiscount(v: unknown): Discount | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const value = Number(o.value);
  if ((o.kind !== "pct" && o.kind !== "eur") || !Number.isFinite(value) || value <= 0) return null;
  return { kind: o.kind, value };
}

/** Líneas guardadas (jsonb) a líneas tipadas; lo que no se entiende se descarta. */
export function readLines(v: unknown): ProposalLine[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x): ProposalLine[] => {
    if (!x || typeof x !== "object") return [];
    const o = x as Record<string, unknown>;
    const kind = o.kind === "budget" || o.kind === "service" || o.kind === "custom" ? o.kind : null;
    if (!kind || typeof o.label !== "string") return [];
    const service = (PROPOSAL_SERVICE_KEYS as readonly unknown[]).includes(o.service) ? (o.service as ProposalServiceKey) : undefined;
    return [{ kind, ...(service ? { service } : {}), label: o.label, ...(typeof o.detail === "string" && o.detail ? { detail: o.detail } : {}), unit_cents: Math.max(0, int(Number(o.unit_cents))), ...(Number(o.list_cents) > 0 ? { list_cents: int(Number(o.list_cents)) } : {}), qty: Math.max(1, int(Number(o.qty)) || 1), discount: readDiscount(o.discount) }];
  });
}

/** Descuento general guardado (columnas discount_kind y discount_value). */
export function readGeneralDiscount(p: { discount_kind: string | null; discount_value: number | null }): Discount | null {
  return readDiscount({ kind: p.discount_kind, value: p.discount_value });
}

/** Texto de un descuento: «10 %» o «50 €». */
export function discountText(d: Discount, money: (cents: number) => string): string {
  return d.kind === "pct" ? `${new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2 }).format(d.value)} %` : money(d.value);
}
