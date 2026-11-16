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
export const artistLabel = (key: string) => FAVORITE_ARTISTS.find(([k]) => k === key)?.[1] ?? key;
export const knownArtists = (keys: string[] | null | undefined) => (keys ?? []).filter((k) => FAVORITE_ARTISTS.some(([v]) => v === k)).slice(0, MAX_FAVORITE_ARTISTS);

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
