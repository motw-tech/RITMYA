import "server-only";
import type { Platform } from "@/lib/database.types";
import { DEFAULT_PRICING, summarizeVideos, type MetricsSummary, type PricingParams, type VideoStat } from "@/lib/pricing";
import { isProductPlatform } from "@/lib/platforms";
import { HandleError, normalizeHandle as normalize, profileUrl as urlFor } from "@/lib/scraping/urls";
import { ScrapeError } from "@/lib/scraping/errors";
import { chartexConfigured, fetchTikTokBioChartex, measureTikTokProfile } from "@/lib/scraping/chartex";

export { ScrapeError };

/**
 * Lectura de métricas públicas y de la bio de un perfil (#290). TikTok va por la API de Chartex (chartex.ts, desde el
 * 15/11/2026); Instagram y YouTube, por Apify, con un actor público por red que se puede cambiar por variables de
 * entorno (APIFY_INSTAGRAM_ACTOR, APIFY_YOUTUBE_ACTOR; APIFY_TIKTOK_ACTOR ya no se usa para perfiles). Sin la clave de
 * la red lanza un error controlado: la app ofrece las cifras a mano y la revisión manual de la vinculación.
 */

const ACTORS = {
  tiktok: process.env.APIFY_TIKTOK_ACTOR || "clockworks~tiktok-profile-scraper",
  instagram: process.env.APIFY_INSTAGRAM_ACTOR || "apify~instagram-profile-scraper",
  youtube: process.env.APIFY_YOUTUBE_ACTOR || "streamers~youtube-scraper",
} as const;

/** Tiempo máximo de un run (la acción que lo lanza declara maxDuration = 90 s). */
const RUN_TIMEOUT_SECS = 70;

export interface ProfileMetrics extends MetricsSummary {
  platform: Platform;
  handle: string;
  url: string;
  followers: number | null;
  raw: unknown;
  /** Foto de perfil (TikTok, Chartex): enlace del CDN de TikTok que caduca; se copia a nuestro Storage al guardar. */
  avatarUrl?: string | null;
  /** Id de la cuenta en la red (TikTok: id numérico del usuario; Instagram: id; YouTube: id del canal), si se lee. */
  externalUserId?: string | null;
}

/** Id de la cuenta en la salida de los actores de Apify (Instagram y YouTube), N1/A7 06/12/2026. */
export function profileUserId(platform: Platform, items: unknown[]): string | null {
  const paths: Record<string, string[]> = { instagram: ["id", "ownerId"], youtube: ["channelId", "aboutChannelInfo.channelId"] };
  for (const it of items) {
    const v = first(it, paths[platform] ?? []);
    if ((typeof v === "string" && v.trim()) || typeof v === "number") return String(v).trim();
  }
  return null;
}

/** ¿Se pueden leer automáticamente los perfiles de esta red? TikTok con Chartex; el resto con Apify. */
export const scrapingEnabled = (platform: Platform = "tiktok") => (platform === "tiktok" ? chartexConfigured() : !!process.env.APIFY_TOKEN);

/** Proveedor que lee cada red (para los textos de la interfaz). */
export const scrapingProvider = (platform: Platform) => (platform === "tiktok" ? "Chartex" : "Apify");

/** Usuario normalizado; los errores de formato salen como ScrapeError("bad_handle") con el mensaje para el creador. */
export function normalizeHandle(platform: Platform, input: string): string {
  if (!isProductPlatform(platform)) throw new ScrapeError("Elige TikTok, Instagram o YouTube.", "unsupported");
  try {
    return normalize(platform, input);
  } catch (e) {
    throw new ScrapeError(e instanceof HandleError ? e.message : "Ese usuario no parece válido.", "bad_handle");
  }
}

export const profileUrl = (platform: Platform, handle: string) => urlFor(platform, handle);

/**
 * Única llamada a Apify de la app (perfiles y vídeos publicados, #337). El token va siempre en la cabecera
 * Authorization, nunca en la URL (que puede acabar en registros de proxies o en trazas de error).
 * `graceSecs`: margen sobre el timeout del run antes de cortar la petición.
 */
export async function runActor(actor: string, input: Record<string, unknown>, timeoutSecs = RUN_TIMEOUT_SECS, graceSecs = 10): Promise<unknown[]> {
  const token = process.env.APIFY_TOKEN;
  if (!token) throw new ScrapeError("APIFY_TOKEN no configurado", "no_token");
  const url = `https://api.apify.com/v2/acts/${actor}/run-sync-get-dataset-items?timeout=${timeoutSecs}&clean=true`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout((timeoutSecs + graceSecs) * 1000),
    });
  } catch (e) {
    throw new ScrapeError(`Apify sin respuesta: ${e instanceof Error ? e.message : String(e)}`, "actor_failed");
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new ScrapeError(`Apify ${res.status}: ${text.slice(0, 200)}`, "actor_failed");
  }
  const data = (await res.json()) as unknown;
  return Array.isArray(data) ? data : [];
}

type AnyRecord = Record<string, unknown>;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const get = (o: unknown, path: string): unknown => path.split(".").reduce<unknown>((acc, k) => (acc && typeof acc === "object" ? (acc as AnyRecord)[k] : undefined), o);
const first = (o: unknown, paths: string[]): unknown => {
  for (const p of paths) {
    const v = get(o, p);
    if (v != null && v !== "") return v;
  }
  return undefined;
};

function toDate(v: unknown): Date | null {
  if (typeof v === "number") return new Date(v < 1e12 ? v * 1000 : v);
  if (typeof v === "string") {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** ¿Es un vídeo (reel) de Instagram? Las fotos y carruseles no cuentan: sus likes no son views (#113). */
const isInstagramVideo = (p: unknown) => {
  const type = String(get(p, "type") ?? "").toLowerCase();
  const product = String(get(p, "productType") ?? "").toLowerCase();
  return type === "video" || product === "clips" || product === "igtv" || get(p, "isVideo") === true;
};

/** Convierte la salida del actor en una lista homogénea de vídeos y seguidores. Solo views reales. */
export function parseItems(platform: Platform, items: unknown[]): { videos: VideoStat[]; followers: number | null } {
  const videos: VideoStat[] = [];
  let followers: number | null = null;
  const push = (viewsRaw: unknown, dateRaw: unknown) => {
    const views = num(viewsRaw);
    const date = toDate(dateRaw);
    if (views != null && date) videos.push({ views, publishedAt: date });
  };
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    switch (platform) {
      case "tiktok":
        followers ??= num(get(item, "authorMeta.fans")) ?? num(get(item, "authorMeta.followers"));
        push(first(item, ["playCount", "stats.playCount"]), first(item, ["createTimeISO", "createTime"]));
        break;
      case "instagram": {
        followers ??= num(get(item, "followersCount")) ?? num(get(item, "ownerFollowersCount"));
        const posts = get(item, "latestPosts");
        for (const p of Array.isArray(posts) ? posts : [item]) {
          if (isInstagramVideo(p)) push(first(p, ["videoPlayCount", "videoViewCount"]), get(p, "timestamp"));
        }
        break;
      }
      case "youtube":
        followers ??= num(first(item, ["numberOfSubscribers", "channelSubscribers", "aboutChannelInfo.numberOfSubscribers"]));
        push(get(item, "viewCount"), first(item, ["date", "publishedAt", "uploadDate"]));
        break;
      default:
        break;
    }
  }
  return { videos, followers };
}

function actorInput(platform: "tiktok" | "instagram" | "youtube", handle: string, url: string, results: number): Record<string, unknown> {
  switch (platform) {
    case "tiktok":
      return { profiles: [handle], resultsPerPage: results, shouldDownloadVideos: false, shouldDownloadCovers: false, shouldDownloadSubtitles: false, profileScrapeSections: ["videos"], profileSorting: "latest" };
    case "instagram":
      // Sirve para instagram-profile-scraper (usernames) y para los actores de publicaciones (directUrls).
      return { usernames: [handle], directUrls: [url], resultsType: "details", resultsLimit: results, addParentData: true };
    case "youtube":
      // Shorts y vídeos del canal; la ficha del canal trae suscriptores y descripción.
      return { startUrls: [{ url }], maxResults: results, maxResultsShorts: results, maxResultStreams: 0 };
  }
}

/** Mide un perfil (TikTok con Chartex, el resto con Apify): mediana de views de los últimos 30 días, con canción y sin publicidad (con el mínimo de vídeos configurado, #113). */
export async function measureProfile(platform: Platform, rawHandle: string, params: PricingParams = DEFAULT_PRICING): Promise<ProfileMetrics> {
  if (!isProductPlatform(platform)) throw new ScrapeError("Esa red no se mide", "unsupported");
  const handle = normalizeHandle(platform, rawHandle);
  const url = profileUrl(platform, handle);
  if (platform === "tiktok") {
    const m = await measureTikTokProfile(handle, params);
    return { platform, handle, url, followers: m.followers, raw: m.raw, videos30d: m.videos30d, videosUsed: m.videosUsed, medianViews: m.medianViews, meanViews: m.meanViews, verified: m.verified, avatarUrl: m.avatarUrl, externalUserId: m.userId };
  }
  const items = await runActor(ACTORS[platform], actorInput(platform, handle, url, 60));
  const { videos, followers } = parseItems(platform, items);
  if (videos.length === 0) throw new ScrapeError("No se han encontrado vídeos públicos en ese perfil", "no_data");
  const summary = summarizeVideos(videos, params);
  return { platform, handle, url, followers, raw: items.slice(0, 60), externalUserId: profileUserId(platform, items), ...summary };
}

/** Texto de la bio en la salida de cada actor. */
export function bioFrom(platform: Platform, items: unknown[]): string | null {
  const paths: Record<string, string[]> = {
    tiktok: ["authorMeta.signature", "signature", "bio"],
    instagram: ["biography", "bio"],
    youtube: ["aboutChannelInfo.channelDescription", "channelDescription", "aboutChannelInfo.description"],
  };
  for (const it of items) {
    const v = first(it, paths[platform] ?? []);
    if (typeof v === "string") return v;
  }
  return null;
}

/**
 * Lee la bio pública de un perfil para comprobar el código de vinculación. Devuelve null si no se puede
 * (sin token, actor caído o perfil sin datos): entonces lo revisa el equipo a mano.
 */
export async function fetchBio(platform: Platform, rawHandle: string): Promise<string | null> {
  if (!isProductPlatform(platform) || !scrapingEnabled(platform)) return null;
  try {
    const handle = normalizeHandle(platform, rawHandle);
    if (platform === "tiktok") return await fetchTikTokBioChartex(handle);
    const items = await runActor(ACTORS[platform], actorInput(platform, handle, profileUrl(platform, handle), 1), 60);
    return bioFrom(platform, items);
  } catch {
    return null;
  }
}

/** Compatibilidad: lectura de la bio de TikTok. */
export const fetchTikTokBio = (rawHandle: string) => fetchBio("tiktok", rawHandle);
