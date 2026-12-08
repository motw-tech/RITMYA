import "server-only";
import type { PostStats } from "@/lib/publication";
import { runActor } from "@/lib/scraping/apify";
import { chartexConfigured, fetchTikTokPosts } from "@/lib/scraping/chartex";
import { CHARTEX_PHOTO_MISSING, CHARTEX_VIDEO_MISSING } from "@/lib/scraping/chartex-parse";
import type { ParsedVideoLink, VideoPlatform } from "@/lib/video-links";

/**
 * Lectura de vídeos publicados concretos (views, likes, cuenta, fecha, texto y sonido). TikTok va por la API de
 * Chartex (chartex.ts, desde el 15/11/2026); Instagram y YouTube, por Apify, con un actor por red configurable por
 * variables de entorno y varios enlaces de la misma red en una sola ejecución. Sin la clave de la red no se lee nada:
 * la verificación queda para revisión manual y las views no se miden.
 */

const POST_ACTORS: Record<VideoPlatform, string> = {
  tiktok: process.env.APIFY_TIKTOK_VIDEO_ACTOR || "clockworks~tiktok-scraper",
  instagram: process.env.APIFY_INSTAGRAM_VIDEO_ACTOR || "apify~instagram-scraper",
  youtube: process.env.APIFY_YOUTUBE_VIDEO_ACTOR || "streamers~youtube-scraper",
};

export const apifyConfigured = () => !!process.env.APIFY_TOKEN;

/** ¿Se pueden leer automáticamente los vídeos de esta red? TikTok con Chartex; Instagram y YouTube con Apify. */
export const postsConfigured = (platform: VideoPlatform) => (platform === "tiktok" ? chartexConfigured() : apifyConfigured());

/** ¿Hay alguna red que se pueda leer automáticamente? */
export const anyPostsConfigured = () => chartexConfigured() || apifyConfigured();

type AnyRecord = Record<string, unknown>;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);
const get = (o: unknown, path: string): unknown => path.split(".").reduce<unknown>((acc, k) => (acc && typeof acc === "object" ? (acc as AnyRecord)[k] : undefined), o);
function toDate(v: unknown): Date | null {
  if (typeof v === "number") return new Date(v < 1e12 ? v * 1000 : v);
  if (typeof v === "string" && v.trim()) {
    const d = new Date(/^\d+$/.test(v) ? Number(v) * 1000 : v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}
const tags = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((t) => (typeof t === "string" ? t : str(get(t, "name")) ?? "")).filter(Boolean) : [];

/** Convierte un elemento del actor en PostStats (null si es un error o no es un vídeo). */
export function parsePostItem(platform: VideoPlatform, item: unknown): (PostStats & { externalId: string | null }) | null {
  if (!item || typeof item !== "object" || get(item, "error") || get(item, "errorDescription")) return null;
  switch (platform) {
    case "tiktok":
      return {
        found: true,
        externalId: str(get(item, "id")),
        url: str(get(item, "webVideoUrl")),
        handle: str(get(item, "authorMeta.name"))?.toLowerCase() ?? null,
        authorId: str(get(item, "authorMeta.id")),
        views: num(get(item, "playCount")) ?? num(get(item, "stats.playCount")),
        likes: num(get(item, "diggCount")) ?? num(get(item, "stats.diggCount")),
        comments: num(get(item, "commentCount")),
        shares: num(get(item, "shareCount")),
        publishedAt: toDate(get(item, "createTimeISO") ?? get(item, "createTime")),
        caption: str(get(item, "text")),
        hashtags: tags(get(item, "hashtags")),
        musicId: str(get(item, "musicMeta.musicId")),
        musicTitle: str(get(item, "musicMeta.musicName")),
      };
    case "instagram":
      return {
        found: true,
        externalId: str(get(item, "shortCode")),
        url: str(get(item, "url")),
        handle: str(get(item, "ownerUsername"))?.toLowerCase() ?? null,
        authorId: str(get(item, "ownerId")),
        views: num(get(item, "videoPlayCount")) ?? num(get(item, "videoViewCount")),
        likes: num(get(item, "likesCount")),
        comments: num(get(item, "commentsCount")),
        shares: null,
        publishedAt: toDate(get(item, "timestamp")),
        caption: str(get(item, "caption")),
        hashtags: tags(get(item, "hashtags")),
        musicId: str(get(item, "musicInfo.audio_id")),
        musicTitle: str(get(item, "musicInfo.song_name")),
      };
    case "youtube": {
      const channelUrl = str(get(item, "channelUrl")) ?? "";
      const at = channelUrl.match(/youtube\.com\/@([^/?#]+)/);
      return {
        found: true,
        externalId: str(get(item, "id")),
        url: str(get(item, "url")),
        handle: (at?.[1] ?? str(get(item, "channelUsername"))?.replace(/^@/, ""))?.toLowerCase() ?? null,
        authorId: str(get(item, "channelId")),
        views: num(get(item, "viewCount")),
        likes: num(get(item, "likes")),
        comments: num(get(item, "commentsCount")),
        shares: null,
        publishedAt: toDate(get(item, "date") ?? get(item, "uploadDate")),
        caption: [str(get(item, "title")), str(get(item, "text"))].filter(Boolean).join("\n") || null,
        hashtags: tags(get(item, "hashtags")),
        musicId: null,
        musicTitle: null,
      };
    }
  }
}

function inputFor(platform: VideoPlatform, urls: string[]): Record<string, unknown> {
  switch (platform) {
    case "tiktok":
      return { postURLs: urls, resultsPerPage: 1, shouldDownloadVideos: false, shouldDownloadCovers: false, shouldDownloadSubtitles: false, shouldDownloadSlideshowImages: false };
    case "instagram":
      return { directUrls: urls, resultsType: "posts", resultsLimit: 1, addParentData: false };
    case "youtube":
      return { startUrls: urls.map((url) => ({ url })), maxResults: urls.length, maxResultsShorts: 0, maxResultStreams: 0 };
  }
}

/**
 * Elemento de error que devuelve el actor para un enlace concreto (null si no lo es). `gone` = el mensaje dice que
 * el vídeo no existe, es privado o se ha borrado (eso sí es «no encontrado»); cualquier otro error (bloqueo, tiempo
 * agotado, límite…) es un fallo puntual que no debe contar para darlo por retirado.
 */
export function parseItemError(item: unknown): { message: string; gone: boolean; urls: string[] } | null {
  if (!item || typeof item !== "object") return null;
  const raw = get(item, "error") ?? get(item, "errorDescription");
  if (!raw) return null;
  const message = (typeof raw === "string" ? raw : str(get(raw, "message")) ?? JSON.stringify(raw)).slice(0, 300);
  const desc = str(get(item, "errorDescription")) ?? "";
  const gone = /not.?found|no longer|does ?n[o']t exist|deleted|removed|private/i.test(`${message} ${desc}`);
  const urls = ["url", "inputUrl", "input", "postUrl", "webVideoUrl", "directUrl", "requestUrl", "submittedVideoUrl"]
    .map((k) => str(get(item, k)))
    .filter((u): u is string => !!u);
  return { message, gone, urls };
}

/** ¿El error es de este enlace? (por la URL que repite el actor o por el id del vídeo). */
const errorMatches = (e: { urls: string[] }, link: ParsedVideoLink) =>
  e.urls.some((u) => u === link.url || (!!link.externalId && u.includes(link.externalId)));

/**
 * Lee varios vídeos de una red. Devuelve un mapa enlace → datos; los que la red no devuelve quedan como
 * { found: false }. Si el actor falla, lanza (no se confunde un fallo de Apify con un vídeo borrado). Un enlace
 * para el que el actor devuelve un error puntual (o un error que no se puede atribuir a ningún enlace) queda como
 * { found: false, error }: ni verificado ni «no encontrado».
 */
export async function fetchPosts(platform: VideoPlatform, links: ParsedVideoLink[], opts: { maxSecs?: number } = {}): Promise<Map<string, PostStats>> {
  if (platform === "tiktok") return links.length ? fetchTikTok(links, opts) : new Map();
  return fetchApifyPosts(platform, links, opts);
}

/** Lectura con Apify (Instagram y YouTube; TikTok solo en los tests del parser de Apify). */
export async function fetchApifyPosts(platform: VideoPlatform, links: ParsedVideoLink[], opts: { maxSecs?: number } = {}): Promise<Map<string, PostStats>> {
  const out = new Map<string, PostStats>();
  if (!links.length) return out;
  // maxSecs: tope de la ejecución para no pasarse del tiempo de la tarea programada (#298).
  const timeout = Math.max(30, Math.min(300, 60 + links.length * 10, opts.maxSecs ?? 300));
  const items = await runActor(POST_ACTORS[platform], inputFor(platform, links.map((l) => l.url)), timeout, 15);
  const parsed = items.map((it) => parsePostItem(platform, it)).filter((p): p is PostStats & { externalId: string | null } => p !== null);
  const errors = items.map(parseItemError).filter((e): e is NonNullable<ReturnType<typeof parseItemError>> => e !== null);
  // Errores que no dicen de qué enlace son: no se puede saber a cuál afectan, así que ningún enlace sin datos cuenta como «no encontrado».
  const orphan = errors.find((e) => !links.some((l) => errorMatches(e, l)));
  // Lote de varios enlaces sin ningún dato ni error (auditoría 14/11/2026): lo normal es que el actor no haya podido leer
  // nada (bloqueo de TikTok, ejecución cortada), no que todos los vídeos hayan desaparecido. Cuenta como error (se
  // reintenta) y no como «no encontrado», que marcaría vídeos como retirados y quitaría pagos. También con un solo enlace
  // (auditoría post-Joan): la relectura al pedir el cobro lee de uno en uno y una lectura vacía lo dejaba retenido y,
  // a la segunda, «retirado». Un vídeo que no existe llega como error del actor («not found»), no como lectura vacía.
  if (parsed.length === 0 && errors.length === 0) {
    for (const link of links) out.set(link.url, { found: false, error: links.length > 1 ? "La lectura no devolvió ningún vídeo del lote." : "La lectura no devolvió el vídeo." });
    return out;
  }
  for (const link of links) {
    // Enlaces cortos sin id: solo se pueden emparejar si se leyeron de uno en uno.
    const hit = link.externalId ? parsed.find((p) => p.externalId === link.externalId) : links.length === 1 ? parsed[0] : undefined;
    if (hit) {
      out.set(link.url, { ...hit, raw: undefined });
      continue;
    }
    const err = errors.find((e) => errorMatches(e, link)) ?? (links.length === 1 ? errors[0] : orphan);
    // Solo un error que dice que no existe cuenta como «no encontrado». Un enlace que no vuelve, sin error (L-V3: de 40
    // vuelven 39), es un fallo pasajero: se vuelve a leer y no suma para darlo por retirado.
    out.set(link.url, err?.gone ? { found: false } : { found: false, error: err?.message ?? "La lectura no devolvió este enlace." });
  }
  return out;
}

/**
 * TikTok: Chartex y, para lo que Chartex no lista (publicaciones de fotos, A1, y vídeos antiguos que no devuelve,
 * 08/12/2026), Apify por la URL como respaldo (si hay APIFY_TOKEN). Solo Apify puede decir «no encontrado» (cuando
 * TikTok responde que el vídeo no existe); lo que Apify tampoco lee se queda con el error de Chartex (fallo pasajero,
 * nunca «retirado»; la medición avisa al admin pasados unos días, ver views.ts).
 */
async function fetchTikTok(links: ParsedVideoLink[], opts: { maxSecs?: number }): Promise<Map<string, PostStats>> {
  const started = Date.now();
  const out = await fetchTikTokPosts(links, opts);
  const missing = links.filter((l) => {
    const error = out.get(l.url)?.error;
    return (l.kind === "photo" && error === CHARTEX_PHOTO_MISSING) || error === CHARTEX_VIDEO_MISSING;
  });
  if (!missing.length || !apifyConfigured()) return out;
  const left = opts.maxSecs != null ? opts.maxSecs - Math.ceil((Date.now() - started) / 1000) : undefined;
  if (left != null && left < 30) return out;
  try {
    const read = await fetchApifyPosts("tiktok", missing, { maxSecs: left });
    for (const l of missing) {
      const p = read.get(l.url);
      if (p && (p.found || !p.error)) out.set(l.url, p);
    }
  } catch {
    // Apify caído: se queda el error de Chartex (fallo pasajero).
  }
  return out;
}
