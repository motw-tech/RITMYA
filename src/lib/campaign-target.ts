/**
 * Quién puede participar en una campaña (especificación de RITMYA, Crear campaña · paso 2): «Cualquiera / Solo chicos /
 * Solo chicas» (visible) y «Filtrar por ciudad» (escondido; sin marcar = toda España). Columnas campaigns.target_gender y
 * campaigns.target_cities. Se aplica al listar las campañas del creador y al proponer.
 */
export const TARGET_GENDERS = [
  ["any", "Cualquiera"],
  ["male", "Solo chicos"],
  ["female", "Solo chicas"],
] as const;
export type TargetGender = (typeof TARGET_GENDERS)[number][0];

export const TARGET_CITIES = ["Madrid", "Barcelona", "Valencia", "Sevilla", "Málaga", "Bilbao"] as const;

export const targetGenderLabel = (g: string | null | undefined) => TARGET_GENDERS.find(([k]) => k === g)?.[1] ?? "Cualquiera";

/** Minúsculas, sin tildes ni signos: «Málaga (España)» → «malaga espana». */
export function cityKey(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñ]+/g, " ")
    .trim();
}

/** La ciudad que escribió el creador (texto libre) es una de las de la campaña: «Madrid, España» vale para Madrid. */
export function cityMatches(creatorCity: string | null | undefined, cities: readonly string[]): boolean {
  if (!cities.length) return true;
  if (!creatorCity) return false;
  const words = ` ${cityKey(creatorCity)} `;
  return cities.some((c) => words.includes(` ${cityKey(c)} `));
}

type Target = { target_gender?: string | null; target_cities?: readonly string[] | null };
type Creator = { gender?: string | null; city?: string | null };

/**
 * Null si el creador puede entrar; si no, el motivo para enseñárselo. El género del creador es «hombre», «mujer»,
 * «grupo», «otro» o «no_dice» (src/lib/creator/validation.ts): «Solo chicos» deja entrar solo a «hombre» y «Solo chicas»
 * solo a «mujer».
 */
export function targetProblem(c: Target, creator: Creator): string | null {
  const g = c.target_gender ?? "any";
  if (g === "male" && creator.gender !== "hombre") return "Esta campaña es solo para chicos.";
  if (g === "female" && creator.gender !== "mujer") return "Esta campaña es solo para chicas.";
  const cities = c.target_cities ?? [];
  if (cities.length && !cityMatches(creator.city, cities)) {
    return creator.city ? `Esta campaña es solo para creadores de ${cities.join(", ")}.` : `Esta campaña es solo para creadores de ${cities.join(", ")}: pon tu ciudad en tu perfil.`;
  }
  return null;
}

/** «Solo chicas · Madrid, Barcelona», o null si la puede hacer cualquiera de cualquier sitio. */
export function targetText(c: Target): string | null {
  const parts = [c.target_gender && c.target_gender !== "any" ? targetGenderLabel(c.target_gender) : null, c.target_cities?.length ? c.target_cities.join(", ") : null].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}
