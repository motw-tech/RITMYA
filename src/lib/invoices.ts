/**
 * Facturas de Ritmya a las organizaciones (20261112140000_facturas_pdf.sql): numeración, IVA y datos del emisor.
 * Lógica pura (sin base de datos) para el formulario, el PDF y los tests. La emisión de verdad la hace la función SQL
 * issue_org_invoice (mismo formato de número y mismo redondeo del IVA).
 */

/** Serie de las facturas emitidas desde la plataforma (fija). */
export const INVOICE_SERIES = "R";
/** IVA general (España). */
export const DEFAULT_VAT_PCT = 21;

/** «2026-R01», «2026-R02»… «2026-R99», «2026-R100»: año, «-R» y el nº del año con al menos dos cifras. */
export function formatInvoiceNumber(year: number, n: number): string {
  if (!Number.isInteger(year) || year < 2000 || year > 2999) throw new Error(`Año no válido: ${year}`);
  if (!Number.isInteger(n) || n < 1) throw new Error(`Número no válido: ${n}`);
  return `${year}-${INVOICE_SERIES}${String(n).padStart(2, "0")}`;
}

/** Lee un número de la serie («2026-R07» → { year: 2026, n: 7 }); null si es de otra numeración (facturas subidas). */
export function parseInvoiceNumber(s: string): { year: number; n: number } | null {
  const m = /^(\d{4})-R(\d{2,})$/.exec(s.trim());
  if (!m) return null;
  const n = Number(m[2]);
  return n >= 1 && formatInvoiceNumber(Number(m[1]), n) === s.trim() ? { year: Number(m[1]), n } : null;
}

export interface VatBreakdown {
  base_cents: number;
  vat_pct: number;
  vat_cents: number;
  total_cents: number;
}

/**
 * IVA sobre la base imponible, redondeado al céntimo (mitad hacia arriba, como round() de Postgres con importes
 * positivos): 100,00 € → 21,00 € de IVA y 121,00 € de total; 0,05 € → 0,01 € de IVA.
 */
export function computeVat(baseCents: number, vatPct = DEFAULT_VAT_PCT): VatBreakdown {
  if (!Number.isInteger(baseCents) || baseCents < 0) throw new Error("La base tiene que ser un número entero de céntimos ≥ 0.");
  if (!Number.isFinite(vatPct) || vatPct < 0 || vatPct > 100) throw new Error("IVA no válido.");
  // Enteros (céntimos × centésimas de %) para no arrastrar errores de coma flotante: 0,5 × 21 = 10,5 → 11 exactos.
  const vat = Math.round((baseCents * Math.round(vatPct * 100)) / 10000);
  return { base_cents: baseCents, vat_pct: vatPct, vat_cents: vat, total_cents: baseCents + vat };
}

/**
 * Base imponible a partir de un total con IVA incluido (un ingreso de 1.000 € → 826,45 € + 173,55 € de IVA): la base cuyo
 * total (computeVat) es exactamente ese importe; si por el redondeo no hay ninguna exacta, la que más se acerca sin pasarse.
 */
export function baseFromTotal(totalCents: number, vatPct = DEFAULT_VAT_PCT): number {
  if (!Number.isInteger(totalCents) || totalCents < 0) throw new Error("El total tiene que ser un número entero de céntimos ≥ 0.");
  const guess = Math.round((totalCents * 100) / (100 + vatPct));
  let best = Math.max(0, guess - 3);
  for (let b = Math.max(0, guess - 3); b <= guess + 3; b++) {
    const t = computeVat(b, vatPct).total_cents;
    if (t === totalCents) return b;
    if (t < totalCents) best = b;
  }
  return best;
}

/** Euros escritos en el formulario («1.234,56», «1234.5», «100») → céntimos; null si no es un importe válido. */
export function eurosToCents(input: string): number | null {
  let s = input.trim().replace(/\s|€/g, "");
  if (!s) return null;
  // Con coma decimal (formato español), los puntos son de miles.
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

/* ---------- Emisor (el titular del aviso legal: Admin → Web → Legal) ---------- */

export interface InvoiceIssuer {
  legal_name: string;
  tax_id: string;
  address: string;
  email: string;
  /** Cuenta para el pago por transferencia (se copia en cada factura al emitirla). */
  bank?: InvoiceBank;
}

/* ---------- Datos bancarios (Admin → Ajustes → Parámetros → Datos de facturación) ---------- */

export interface InvoiceBank {
  holder: string;
  bank: string;
  bank_address: string;
  iban: string;
  bic: string;
}

/** Cuenta de Algarete Producciones S.L. (13/11/2026); se cambia en Parámetros sin tocar el código. */
export const DEFAULT_INVOICE_BANK: InvoiceBank = {
  holder: "Algarete Producciones S.L.",
  bank: "CaixaBank",
  bank_address: "Av. de Andalucía, 93, 18640 Padul (Granada)",
  iban: "ES6721005529940200057847",
  bic: "CAIXESBBXXX",
};

const BANK_LIMITS: Record<keyof InvoiceBank, number> = { holder: 200, bank: 120, bank_address: 300, iban: 40, bic: 11 };

/** Valor guardado → datos bancarios (los que falten, los de por defecto; vacíos a propósito = sin datos). */
export function readInvoiceBank(stored: unknown): InvoiceBank {
  const o = stored && typeof stored === "object" && !Array.isArray(stored) ? (stored as Record<string, unknown>) : null;
  if (!o) return { ...DEFAULT_INVOICE_BANK };
  const str = (k: keyof InvoiceBank) => (typeof o[k] === "string" ? (o[k] as string).trim() : DEFAULT_INVOICE_BANK[k]);
  return { holder: str("holder"), bank: str("bank"), bank_address: str("bank_address"), iban: str("iban").replace(/\s/g, "").toUpperCase(), bic: str("bic").replace(/\s/g, "").toUpperCase() };
}

/** «ES6721005529940200057847» → «ES67 2100 5529 9402 0005 7847». */
export function formatIban(iban: string): string {
  return iban.replace(/\s/g, "").toUpperCase().replace(/(.{4})/g, "$1 ").trim();
}

/** Validación del formulario de datos bancarios. `validIban`: la comprobación del IBAN (sepa.ts). */
export function parseInvoiceBank(input: unknown, validIban: (iban: string) => boolean): { ok: true; value: InvoiceBank } | { ok: false; errors: Partial<Record<keyof InvoiceBank, string>> } {
  const v = readInvoiceBank(input && typeof input === "object" ? input : {});
  const errors: Partial<Record<keyof InvoiceBank, string>> = {};
  for (const k of Object.keys(BANK_LIMITS) as (keyof InvoiceBank)[]) if (v[k].length > BANK_LIMITS[k]) errors[k] = `Como mucho ${BANK_LIMITS[k]} caracteres.`;
  if (v.iban && !validIban(v.iban)) errors.iban = "IBAN no válido.";
  if (v.bic && !/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(v.bic)) errors.bic = "BIC no válido (8 u 11 letras y números).";
  if (v.iban && !v.holder) errors.holder = "Escribe el titular de la cuenta.";
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value: v };
}

export const DEFAULT_INVOICE_ISSUER: InvoiceIssuer = { legal_name: "", tax_id: "", address: "", email: "" };

const LIMITS: Record<"legal_name" | "tax_id" | "address" | "email", number> = { legal_name: 200, tax_id: 30, address: 400, email: 200 };

/** Valor guardado → emisor completo (los campos que falten o no sean texto, vacíos o por defecto). */
export function readInvoiceIssuer(stored: unknown): InvoiceIssuer {
  const o = stored && typeof stored === "object" && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {};
  const str = (k: "legal_name" | "tax_id" | "address" | "email") => (typeof o[k] === "string" ? (o[k] as string).trim() : DEFAULT_INVOICE_ISSUER[k]);
  // Datos bancarios copiados en la factura (las emitidas antes del 13/11/2026 no los tienen).
  const bank = o.bank && typeof o.bank === "object" ? readInvoiceBank(o.bank) : undefined;
  return { legal_name: str("legal_name"), tax_id: str("tax_id"), address: str("address"), email: str("email"), ...(bank ? { bank } : {}) };
}

/** Validación del formulario de Admin → Parámetros (vacíos permitidos, salvo la razón social). */
export function parseInvoiceIssuer(input: unknown): { ok: true; value: InvoiceIssuer } | { ok: false; errors: Partial<Record<keyof InvoiceIssuer, string>> } {
  const v = readInvoiceIssuer(input);
  const errors: Partial<Record<keyof InvoiceIssuer, string>> = {};
  for (const k of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) if (v[k].length > LIMITS[k]) errors[k] = `Como mucho ${LIMITS[k]} caracteres.`;
  if (!v.legal_name) errors.legal_name = "Escribe la razón social.";
  if (v.tax_id && !/^[A-Z0-9-]{8,15}$/i.test(v.tax_id.replace(/\s/g, ""))) errors.tax_id = "NIF/CIF no válido.";
  if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) errors.email = "Email no válido.";
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value: { ...v, tax_id: v.tax_id.replace(/\s/g, "").toUpperCase() } };
}

/** Qué falta para poder emitir (o generar el PDF de) una factura con este emisor; null si nada. */
export function issuerMissing(issuer: Partial<InvoiceIssuer> | null | undefined): string | null {
  const missing = [!issuer?.legal_name?.trim() && "razón social", !issuer?.tax_id?.trim() && "NIF/CIF", !issuer?.address?.trim() && "dirección"].filter(Boolean);
  return missing.length ? `Faltan datos del emisor de las facturas (${missing.join(", ")}): complétalos en Admin → Web → Legal (datos del titular).` : null;
}

/** Datos del cliente copiados en la factura al emitirla. */
export interface InvoiceClient {
  name: string;
  tax_id: string;
  address: string;
}

/* ---------- Estado y rectificativas ---------- */

/** Estado para mostrar: una rectificativa (importes en negativo) no es un cobro, así que se dice qué es. */
export function invoiceStatusLabel(i: { status: string; rectifies_id?: string | null }): string {
  if (i.status === "void") return "Anulada";
  if (i.rectifies_id) return "Rectificativa";
  return i.status === "paid" ? "Pagada" : "Pendiente";
}
