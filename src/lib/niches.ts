/** Tipos de contenido orientados a sounds. Lista única para el onboarding, Mi cuenta y el admin. */
export const NICHES = [
  ["lipsync", "Lipsync"],
  ["trends", "Trends"],
  ["baile", "Bailes"],
  ["humor", "Humor"],
  ["pareja", "Pareja y familia"],
  ["lifestyle", "Lifestyle / vlog"],
  ["deporte", "Deporte y fitness"],
  ["moda", "Moda y belleza"],
  ["gaming", "Gaming"],
  ["viajes", "Viajes"],
  ["comida", "Comida"],
  ["otros", "Otros"],
] as const;

export type NicheKey = (typeof NICHES)[number][0];
export const MAX_NICHES = 3;

export const nicheLabel = (key: string) => NICHES.find(([k]) => k === key)?.[1] ?? key;
export const knownNiches = (keys: string[]) => keys.filter((k) => NICHES.some(([v]) => v === k)).slice(0, MAX_NICHES);

export const LANGS = [
  ["es", "Español"],
  ["ca", "Catalán"],
  ["en", "Inglés"],
  ["pt", "Portugués"],
] as const;

export const COUNTRIES = [
  ["ES", "España"],
  ["MX", "México"],
  ["AR", "Argentina"],
  ["CO", "Colombia"],
  ["CL", "Chile"],
  ["PE", "Perú"],
  ["US", "Estados Unidos"],
  ["PT", "Portugal"],
  ["IT", "Italia"],
  ["FR", "Francia"],
  ["OT", "Otro"],
] as const;
