/**
 * Ciudad, edad y género del creador (reunión del 13/11/2026): para vender perfiles por ciudad, edad y género a marcas y
 * eventos. Funciones puras: las usan el alta, Mi cuenta, el admin y las propuestas del artista.
 */

export const GENDERS = [
  ["mujer", "Mujer"],
  ["hombre", "Hombre"],
  // Grupos (dúos, bandas, colectivos): tarea del 13/11/2026 «hombre, mujer, grupo, otro».
  ["grupo", "Grupo"],
  ["otro", "Otro"],
  ["no_dice", "Prefiero no decirlo"],
] as const;
export type Gender = (typeof GENDERS)[number][0];
export const genderLabel = (g: string | null | undefined): string | null => GENDERS.find(([k]) => k === g)?.[1] ?? null;

export const MIN_AGE = 18;
export const MAX_AGE = 100;

/** Rangos de edad del filtro del admin: [clave, etiqueta, mínimo, máximo (incluido) o null]. */
export const AGE_RANGES = [
  ["18-24", "18–24", 18, 24],
  ["25-34", "25–34", 25, 34],
  ["35+", "35+", 35, null],
] as const;

/** «YYYY-MM-DD» válido (fecha real del calendario) → [año, mes, día]; si no, null. */
function parseYmd(ymd: string): [number, number, number] | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return [y, mo, d];
}

/** Hoy como [año, mes, día] en Madrid (la referencia de la plataforma). */
function todayMadrid(now: Date): [number, number, number] {
  const [y, mo, d] = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(now).split("-").map(Number);
  return [y, mo, d];
}

/** Años cumplidos a fecha de hoy (Madrid); null si la fecha falta, no es válida o es futura. */
export function ageFromBirthDate(birth: string | null | undefined, now = new Date()): number | null {
  const b = birth ? parseYmd(birth.slice(0, 10)) : null;
  if (!b) return null;
  const [ty, tm, td] = todayMadrid(now);
  const age = ty - b[0] - (tm < b[1] || (tm === b[1] && td < b[2]) ? 1 : 0);
  return age < 0 ? null : age;
}

/** Error de la fecha de nacimiento (formato, 18 años como mínimo, 100 como mucho) o null si vale. */
export function birthDateError(birth: string, now = new Date()): string | null {
  if (!parseYmd(birth)) return "Escribe tu fecha de nacimiento.";
  const age = ageFromBirthDate(birth, now);
  if (age == null) return "La fecha de nacimiento no puede ser futura.";
  if (age < MIN_AGE) return "Tienes que tener 18 años o más para registrarte como creador.";
  if (age > MAX_AGE) return "Revisa tu fecha de nacimiento.";
  return null;
}

/**
 * Edad para aprobar, apuntarse a campañas o crearlo desde el admin (C3 de la auditoría de Joan, 06/12/2026): «ok» con
 * 18 años o más, «minor» si la fecha es de menor (o no es válida) y «missing» si no hay fecha. La base de datos para a
 * los menores (is_adult); a quien no tiene fecha lo para la aplicación.
 */
export function ageCheck(birth: string | null | undefined, now = new Date()): "ok" | "minor" | "missing" {
  if (!birth) return "missing";
  const age = ageFromBirthDate(birth, now);
  return age != null && age >= MIN_AGE ? "ok" : "minor";
}

/** Texto para el creador cuando la edad no le deja apuntarse a una campaña (null si puede). */
export function ageApplyError(birth: string | null | undefined, now = new Date(), what: "campañas" | "eventos" = "campañas"): string | null {
  const a = ageCheck(birth, now);
  if (a === "missing") return "Antes de apuntarte, añade tu fecha de nacimiento en Cuenta: solo pueden participar mayores de 18 años.";
  if (a === "minor") return `Tienes que tener 18 años o más para apuntarte a ${what}.`;
  return null;
}

/** ¿Le falta al creador la ciudad, la fecha de nacimiento o el género? (creadores dados de alta antes del 13/11/2026) */
export const missingDemographics = (c: { city?: string | null; birth_date?: string | null; gender?: string | null }) => !c.city || !c.birth_date || !c.gender;
