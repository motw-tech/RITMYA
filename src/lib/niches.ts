/**
 * Tipo de sonidos que usa el creador en su contenido (16/11/2026; antes, tipo de vídeos: lipsync, lifestyle…). Se guarda
 * en `creators.niches`. Lista única para el onboarding, Mi cuenta y el admin.
 */
export const NICHES = [
  ["maleanteo", "Maleanteo / Calle"],
  ["urbano", "Urbano / Comercial"],
  ["pop", "Pop"],
  ["under", "Under / Alternativo"],
  ["flamenco", "Flamenco"],
  ["rap", "Rap"],
  ["otro", "Otro"],
] as const;

export type NicheKey = (typeof NICHES)[number][0];
export const MAX_NICHES = 2;

/** Tipos de vídeo de antes del 16/11/2026: siguen en perfiles antiguos y se enseñan con su nombre. */
const LEGACY_NICHES: Record<string, string> = {
  lipsync: "Lipsync", musica: "Música", baile: "Bailes", humor: "Humor", pareja: "Pareja y familia", lifestyle: "Lifestyle / vlog",
  deporte: "Deporte y fitness", moda: "Moda y belleza", gaming: "Gaming", viajes: "Viajes", comida: "Comida", otros: "Otros", trends: "Trends",
};

export const nicheLabel = (key: string) => NICHES.find(([k]) => k === key)?.[1] ?? LEGACY_NICHES[key] ?? key;
export const knownNiches = (keys: string[]) => keys.filter((k) => NICHES.some(([v]) => v === k)).slice(0, MAX_NICHES);

/** Artistas que el creador suele usar en sus vídeos (16/11/2026): se guardan por clave en `creators.favorite_artists`. */
export const FAVORITE_ARTISTS = [
  ["jc", "JC"],
  ["cyril", "Cyril"],
  ["clarent", "Clarent"],
  ["fronti", "Fronti"],
  ["lucho", "Lucho"],
  ["alleh", "Alleh"],
  ["mvrk", "Mvrk"],
  ["cmari", "Cmari"],
  ["omar_montes", "Omar Montes"],
  ["rosalia", "Rosalía"],
  ["judeline", "Judeline"],
] as const;

export const MAX_FAVORITE_ARTISTS = 4;
/** Largo de un artista escrito a mano (C15 de la auditoría de Joan). */
export const ARTIST_NAME_MAX = 40;
/** Sin tildes ni mayúsculas, para buscar y comparar («Rosalía» = «rosalia»). */
export const foldText = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
/** Un artista de la lista se guarda por su clave; uno escrito a mano, tal cual (y se enseña tal cual). */
export const artistLabel = (key: string) => FAVORITE_ARTISTS.find(([k]) => k === key)?.[1] ?? key;
/**
 * Artista elegido o escrito (C15 de la auditoría de Joan, 06/12/2026: la lista de 11 nombres se quedaba corta). Si
 * coincide con uno de la lista (sin mirar tildes ni mayúsculas), su clave; si no, el nombre limpio (espacios de más
 * fuera, como mucho ARTIST_NAME_MAX caracteres). Vacío o de una letra: null.
 */
export function normalizeArtist(raw: string): string | null {
  const name = raw.replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > ARTIST_NAME_MAX) return null;
  const f = foldText(name);
  const known = FAVORITE_ARTISTS.find(([k, l]) => foldText(l) === f || k === f.replace(/\s+/g, "_"));
  return known ? known[0] : name;
}
/** Artistas guardados, limpios y sin repetir (también los escritos a mano), hasta el máximo. */
export const knownArtists = (keys: string[] | null | undefined) => {
  const out: string[] = [];
  for (const k of keys ?? []) {
    const n = normalizeArtist(k);
    if (n && !out.some((x) => foldText(x) === foldText(n))) out.push(n);
  }
  return out.slice(0, MAX_FAVORITE_ARTISTS);
};
/** Sugerencias de la lista que encajan con lo escrito y no están elegidas. */
export const artistSuggestions = (query: string, chosen: string[]) => {
  const q = foldText(query);
  return FAVORITE_ARTISTS.filter(([k, l]) => !chosen.includes(k) && (!q || foldText(l).includes(q)));
};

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

/**
 * Países para los datos fiscales: códigos ISO 3166-1 reales (sin "Otro", #233). UE/EEE y los habituales de la
 * plataforma; si falta alguno, se añade aquí.
 */
export const FISCAL_COUNTRIES = [
  ["ES", "España"],
  ["PT", "Portugal"],
  ["FR", "Francia"],
  ["IT", "Italia"],
  ["DE", "Alemania"],
  ["AD", "Andorra"],
  ["BE", "Bélgica"],
  ["NL", "Países Bajos"],
  ["IE", "Irlanda"],
  ["AT", "Austria"],
  ["CH", "Suiza"],
  ["GB", "Reino Unido"],
  ["PL", "Polonia"],
  ["RO", "Rumanía"],
  ["SE", "Suecia"],
  ["DK", "Dinamarca"],
  ["NO", "Noruega"],
  ["FI", "Finlandia"],
  ["GR", "Grecia"],
  ["LU", "Luxemburgo"],
  ["MX", "México"],
  ["AR", "Argentina"],
  ["CO", "Colombia"],
  ["CL", "Chile"],
  ["PE", "Perú"],
  ["EC", "Ecuador"],
  ["VE", "Venezuela"],
  ["UY", "Uruguay"],
  ["DO", "República Dominicana"],
  ["US", "Estados Unidos"],
] as const;
