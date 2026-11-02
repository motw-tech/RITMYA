import "server-only";
import type { Platform } from "@/lib/database.types";
import { summarizeVideos, type MetricsSummary, type VideoStat } from "@/lib/pricing";

/**
 * Lectura de métricas públicas de un perfil a través de Apify.
 * Un actor por plataforma; los nombres se pueden cambiar por variables de entorno.
 * Si no hay APIFY_TOKEN, lanza un error controlado y la app ofrece la entrada manual.
 */

const ACTORS: Record<Platform, string> = {
  tiktok: process.env.APIFY_TIKTOK_ACTOR || "clockworks~tiktok-profile-scraper",
  instagram: process.env.APIFY_INSTAGRAM_ACTOR || "apify~instagram-scraper",
  youtube: process.env.APIFY_YOUTUBE_ACTOR || "streamers~youtube-scraper",
  facebook: process.env.APIFY_FACEBOOK_ACTOR || "apify~facebook-pages-scraper",
};

export interface ProfileMetrics extends MetricsSummary {
  platform: Platform;
  handle: string;
  url: string;
  followers: number | null;
  raw: unknown;
}

export class ScrapeError extends Error {
  constructor(message: string, public readonly code: "no_token" | "actor_failed" | "no_data" | "bad_handle") {
    super(message);
  }
}

export function normalizeHandle(platform: Platform, input: string): string {
  let h = input.trim();
  try {
    if (h.startsWith("http")) {
      const u = new URL(h);
      const parts = u.pathname.split("/").filter(Boolean);
      h = parts[0] || "";
    }
  } catch {
    /* no era URL */
  }
  h = h.replace(/^@/, "");
  if (!/^[A-Za-z0-9._-]{2,60}$/.test(h)) {
    throw new ScrapeError("Nombre de usuario no válido", "bad_handle");
  }
  return h;
}

export function profileUrl(platform: Platform, handle: string): string {
  switch (platform) {
    case "tiktok":
      return `https://www.tiktok.com/@${handle}`;
    case "instagram":
      return `https://www.instagram.com/${handle}/`;
    case "youtube":
      return `https://www.youtube.com/@${handle}`;
    case "facebook":
      return `https://www.facebook.com/${handle}`;
  }
}

async function runActor(actor: string, input: Record<string, unknown>, timeoutSecs = 120): Promise<unknown[]> {
  const token = process.env.APIFY_TOKEN;
  if (!token) throw new ScrapeError("APIFY_TOKEN no configurado", "no_token");
  const url = `https://api.apify.com/v2/acts/${actor}/run-sync-get-dataset-items?token=${encodeURIComponent(token)}&timeout=${timeoutSecs}&clean=true`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout((timeoutSecs + 15) * 1000),
  });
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

function toDate(v: unknown): Date | null {
  if (typeof v === "number") return new Date(v < 1e12 ? v * 1000 : v);
  if (typeof v === "string") {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** Convierte la salida del actor en una lista homogénea de vídeos y seguidores. */
function parseItems(platform: Platform, items: unknown[]): { videos: VideoStat[]; followers: number | null } {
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
        push(get(item, "playCount") ?? get(item, "stats.playCount"), get(item, "createTimeISO") ?? get(item, "createTime"));
        break;
      case "instagram": {
        followers ??= num(get(item, "followersCount")) ?? num(get(item, "ownerFollowersCount"));
        const posts = get(item, "latestPosts");
        if (Array.isArray(posts)) {
          for (const p of posts) push(get(p, "videoViewCount") ?? get(p, "videoPlayCount") ?? get(p, "likesCount"), get(p, "timestamp"));
        } else {
          push(get(item, "videoViewCount") ?? get(item, "videoPlayCount") ?? get(item, "likesCount"), get(item, "timestamp"));
        }
        break;
      }
      case "facebook":
        break;
      case "youtube":
        followers ??= num(get(item, "numberOfSubscribers")) ?? num(get(item, "channelSubscribers"));
        push(get(item, "viewCount"), get(item, "date") ?? get(item, "publishedAt"));
        break;
    }
  }
  return { videos, followers };
}

export async function measureProfile(platform: Platform, rawHandle: string): Promise<ProfileMetrics> {
  const handle = normalizeHandle(platform, rawHandle);
  const url = profileUrl(platform, handle);
  let input: Record<string, unknown>;
  switch (platform) {
    case "facebook":
      throw new ScrapeError("Facebook todavía no se mide automáticamente", "actor_failed");
    case "tiktok":
      input = { profiles: [handle], resultsPerPage: 40, shouldDownloadVideos: false, shouldDownloadCovers: false, shouldDownloadSubtitles: false, profileScrapeSections: ["videos"], profileSorting: "latest" };
      break;
    case "instagram":
      input = { directUrls: [url], resultsType: "posts", resultsLimit: 40, addParentData: true };
      break;
    case "youtube":
      input = { startUrls: [{ url: `${url}/videos` }], maxResults: 40, maxResultsShorts: 40 };
      break;
  }
  const items = await runActor(ACTORS[platform], input);
  const { videos, followers } = parseItems(platform, items);
  if (videos.length === 0) throw new ScrapeError("No se han encontrado vídeos públicos en ese perfil", "no_data");
  const summary = summarizeVideos(videos);
  return { platform, handle, url, followers, raw: items.slice(0, 40), ...summary };
}

/** Lee la bio pública de un perfil de TikTok (para comprobar el código de vinculación). Devuelve null si no se puede. */
export async function fetchTikTokBio(rawHandle: string): Promise<string | null> {
  const handle = normalizeHandle("tiktok", rawHandle);
  try {
    const items = await runActor(ACTORS.tiktok, { profiles: [handle], resultsPerPage: 1, shouldDownloadVideos: false, shouldDownloadCovers: false, shouldDownloadSubtitles: false, profileScrapeSections: ["videos"], profileSorting: "latest" }, 90);
    for (const it of items) {
      const sig = get(it, "authorMeta.signature") ?? get(it, "signature") ?? get(it, "bio");
      if (typeof sig === "string") return sig;
    }
  } catch {
    /* sin token o actor caído: se verifica a mano */
  }
  return null;
}
