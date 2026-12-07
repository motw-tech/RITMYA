import { z } from "zod";
import { ARTIST_NAME_MAX, COUNTRIES, FISCAL_COUNTRIES, foldText, LANGS, MAX_FAVORITE_ARTISTS, MAX_NICHES, NICHES, normalizeArtist } from "@/lib/niches";
import { AUDIENCE_COUNTRIES } from "@/lib/pricing";
import { cleanIban, cleanRevolutTag, cleanTaxId, ibanError, isRevolutIban, revolutTagError, spanishTaxIdError } from "@/lib/creator/fiscal";
import { birthDateError } from "@/lib/creator/demographics";
import { eurAmountSchema } from "@/lib/money-input";

/**
 * Esquemas compartidos del perfil del creador (#115, #233): listas cerradas para nichos, idioma y países, y un
 * mensaje por campo. Los usan el onboarding y Mi cuenta; las acciones validan todo antes de escribir nada.
 */

const keys = <T extends readonly (readonly [string, string])[]>(xs: T) => xs.map(([k]) => k) as [T[number][0], ...T[number][0][]];

export const displayNameSchema = z.string().trim().min(2, "Tu nombre necesita al menos 2 letras.").max(80, "Tu nombre admite 80 caracteres como mucho.");
export const countrySchema = z.enum(keys(COUNTRIES), { error: "Elige tu país de la lista." });
export const languageSchema = z.enum(keys(LANGS), { error: "Elige el idioma de la lista." });
export const audienceSchema = z.enum(AUDIENCE_COUNTRIES.map(([k]) => k) as [string, ...string[]], { error: "Elige de dónde es tu audiencia de la lista." });
export const nichesSchema = z
  .array(z.enum(keys(NICHES), { error: "Ese tipo de sonido no está en la lista." }))
  .min(1, "Elige al menos un tipo de sonido.")
  .max(MAX_NICHES, `Como máximo ${MAX_NICHES} tipos de sonido.`)
  .transform((xs) => [...new Set(xs)]);
/**
 * Artistas que suele usar (16/11/2026): de 1 a 4. Desde el 06/12/2026 (C15 de la auditoría de Joan) también escritos a
 * mano: los de la lista se guardan por su clave y los demás por su nombre (normalizeArtist).
 */
export const favoriteArtistsSchema = z
  .array(z.string({ error: "Escribe el nombre del artista." }).max(200, "Nombre de artista demasiado largo."), { error: "Elige al menos un artista." })
  .transform((xs, ctx) => {
    const out: string[] = [];
    for (const x of xs) {
      const n = normalizeArtist(x);
      if (!n) {
        ctx.addIssue({ code: "custom", message: `Escribe el nombre del artista (de 2 a ${ARTIST_NAME_MAX} caracteres).` });
        return z.NEVER;
      }
      if (!out.some((y) => foldText(y) === foldText(n))) out.push(n);
    }
    return out;
  })
  .pipe(z.array(z.string()).min(1, "Elige al menos un artista.").max(MAX_FAVORITE_ARTISTS, `Como máximo ${MAX_FAVORITE_ARTISTS} artistas.`));

/** ¿Necesita factura? (reunión del 07/11/2026): autónomos y sociedades facturan; los particulares, no. */
export const FISCAL_KINDS = [
  ["particular", "Particular", "Persona física sin alta de autónomo"],
  ["autonomo", "Autónomo", "Dado de alta como autónomo: emites factura"],
  ["empresa", "Sociedad", "Cobras a través de una empresa"],
] as const;
export type FiscalKind = (typeof FISCAL_KINDS)[number][0];
export const fiscalKindSchema = z.enum(["particular", "autonomo", "empresa"], { error: "Dinos si eres particular, autónomo o sociedad." });
// Ciudad, fecha de nacimiento y género (reunión del 13/11/2026). La fecha sustituye a la casilla «tengo 18 años o
// más»: los 18 (y un tope de 100) se calculan con ella.
export const citySchema = z.string({ error: "Escribe tu ciudad." }).trim().min(2, "Escribe tu ciudad.").max(80, "Ciudad demasiado larga (80 caracteres).");
export const birthDateSchema = z
  .string({ error: "Escribe tu fecha de nacimiento." })
  .trim()
  .superRefine((v, ctx) => {
    const e = birthDateError(v);
    if (e) ctx.addIssue({ code: "custom", message: e });
  });
export const genderSchema = z.enum(["mujer", "hombre", "grupo", "otro", "no_dice"], { error: "Elige tu género (o «Prefiero no decirlo»)." });
export const demographicsSchema = z.object({ city: citySchema, birth_date: birthDateSchema, gender: genderSchema });
export const basicsSchema = z.object({ display_name: displayNameSchema, country: countrySchema, fiscal_kind: fiscalKindSchema }).extend(demographicsSchema.shape);
export const nicheSchema = z.object({ niches: nichesSchema, content_language: languageSchema, favorite_artists: favoriteArtistsSchema });
export const profileSchema = z.object({ niches: nichesSchema, content_language: languageSchema, audience_country: audienceSchema });
/** Precio por vídeo del perfil, con céntimos (C10). Los límites dependen del sugerido y se comprueban aparte. */
export const priceEurSchema = eurAmountSchema({ min: 1, max: 10_000, required: "Indica tu precio en euros.", minText: "El precio mínimo es 1 €.", maxText: "El precio máximo es 10.000 €." });

export const fiscalSchema = z
  .object({
    fiscal_name: z.string().trim().min(3, "Escribe tu nombre completo o la razón social.").max(120, "Nombre demasiado largo (120 caracteres)."),
    tax_id: z.string().trim().min(1, "Escribe tu identificador fiscal.").max(30, "Identificador demasiado largo.").transform(cleanTaxId),
    address: z.string().trim().min(5, "Escribe tu dirección completa (calle y número).").max(200, "Dirección demasiado larga."),
    city: z.string().trim().min(2, "Escribe la ciudad.").max(80, "Ciudad demasiado larga."),
    postal_code: z.string().trim().min(3, "Escribe el código postal.").max(12, "Código postal demasiado largo."),
    country: z.enum(keys(FISCAL_COUNTRIES), { error: "Elige el país de la lista." }),
    iban: z.string().trim().transform(cleanIban),
    // Del sistema anterior (07/11/2026: particulares por PayPal). Desde el 17/11/2026 todos cobran a su IBAN y PayPal
    // está «próximamente»: se acepta para no romper datos guardados, pero ya no decide a dónde se paga.
    paypal_email: z.string().trim().toLowerCase().max(254, "Email demasiado largo.").optional(),
    // Usuario de Revolut (@revtag) para pagar más rápido (24/11/2026): opcional y solo con un IBAN de Revolut.
    revolut_tag: z.string().trim().max(40, "Usuario demasiado largo.").transform(cleanRevolutTag).optional(),
    kind: fiscalKindSchema.optional(),
    is_company: z.boolean().optional(),
    vat_registered: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
    // Todos cobran por transferencia a su IBAN (17/11/2026); la misma regla que payout_destination_ok en SQL.
    const iban = ibanError(v.iban);
    if (iban) ctx.addIssue({ code: "custom", path: ["iban"], message: iban });
    const tag = v.revolut_tag && isRevolutIban(v.iban) ? revolutTagError(v.revolut_tag) : null;
    if (tag) ctx.addIssue({ code: "custom", path: ["revolut_tag"], message: tag });
    // En España solo vale NIF, NIE o CIF; el pasaporte, solo con otro país.
    if (v.country === "ES") {
      const tax = spanishTaxIdError(v.tax_id);
      if (tax) ctx.addIssue({ code: "custom", path: ["tax_id"], message: tax });
      if (!/^\d{5}$/.test(v.postal_code)) ctx.addIssue({ code: "custom", path: ["postal_code"], message: "El código postal español tiene 5 dígitos." });
    } else if (v.tax_id.length < 5) {
      ctx.addIssue({ code: "custom", path: ["tax_id"], message: v.is_company ? "Escribe el identificador fiscal de tu empresa." : "Escribe tu identificador fiscal o tu número de pasaporte." });
    }
  })
  // El usuario de Revolut solo se guarda con un IBAN de Revolut (si cambia a otro banco, se quita).
  .transform((v) => ({ ...v, revolut_tag: v.revolut_tag && isRevolutIban(v.iban) ? v.revolut_tag : undefined }));
export type FiscalInput = z.input<typeof fiscalSchema>;
/** Tipo fiscal: el guardado o, en datos antiguos, deducido de empresa / IVA. */
export function fiscalKindOf(f: { kind?: string | null; is_company?: boolean | null; vat_registered?: boolean | null } | null | undefined): FiscalKind {
  if (f?.kind === "particular" || f?.kind === "autonomo" || f?.kind === "empresa") return f.kind;
  return f?.is_company ? "empresa" : f?.vat_registered ? "autonomo" : "particular";
}
/** ¿Cobra sin factura? Los particulares (07/11/2026); desde el 17/11/2026 también por transferencia a su IBAN. */
export const invoiceFree = (f: Parameters<typeof fiscalKindOf>[0]) => fiscalKindOf(f) === "particular";
export type FiscalData = z.output<typeof fiscalSchema>;

/**
 * Todos los errores de zod a la vez (C12 de la auditoría de Joan: antes salían de uno en uno). Un mensaje por campo
 * (el primero de cada uno), y `error` resume cuántos hay para el aviso general del formulario.
 */
export function allIssues(error: z.ZodError): { error: string; field?: string; fieldErrors: Record<string, string> } {
  const fieldErrors: Record<string, string> = {};
  const loose: string[] = [];
  for (const i of error.issues) {
    const key = i.path?.[0] != null ? String(i.path[0]) : null;
    if (key == null) loose.push(i.message);
    else if (!(key in fieldErrors)) fieldErrors[key] = i.message;
  }
  const keys = Object.keys(fieldErrors);
  const n = keys.length + loose.length;
  const first = keys.length ? fieldErrors[keys[0]] : (loose[0] ?? "Revisa los datos.");
  return { error: n > 1 ? `Hay ${n} datos por corregir: los tienes marcados debajo de cada campo.` : first, field: keys[0], fieldErrors };
}

/** Primer error de zod como { error, field }. */
export function firstIssue(error: z.ZodError): { error: string; field?: string } {
  const i = error.issues[0];
  return { error: i?.message ?? "Revisa los datos.", field: i?.path?.[0] != null ? String(i.path[0]) : undefined };
}
