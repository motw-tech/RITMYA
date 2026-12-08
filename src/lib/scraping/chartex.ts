import "server-only";
import { DEFAULT_PRICING, summarizeVideos, type PricingParams } from "@/lib/pricing";
import type { PostStats } from "@/lib/publication";
import type { ParsedVideoLink } from "@/lib/video-links";
import { ScrapeError } from "@/lib/scraping/errors";
import { CHARTEX_VIDEO_MISSING, chartexData, chartexHasNext, chartexItems, chartexRefreshFollowers, dateWindow, matchChartexPosts, parseChartexProfile, parseSongDaily, type SoundDay } from "@/lib/scraping/chartex-parse";

/**
 * Lectura de TikTok con la API de Chartex (https://chartex.com/apidocs): perfil (seguidores, bio, mediana de views)
 * y vídeos publicados (verificación y views diarias). Instagram y YouTube siguen con Apify.
 *
 * Autenticación: cabeceras X-APP-ID y X-APP-TOKEN (variables CHARTEX_APP_ID y CHARTEX_APP_TOKEN, del API Dashboard de
 * Chartex). Límite: 1.000 peticiones por minuto; cada petición cuenta en el plan (GET /usage/ no cuenta).
 *
 * Chartex solo da datos de cuentas que tiene en su base: una cuenta nueva se da de alta (POST /tiktok/accounts/add/,
 * que además activa el seguimiento diario de sus vídeos) y sus datos aparecen en aproximadamente una hora.
 */

const BASE = "https://api.chartex.com/external/v1";
const TIMEOUT_MS = 25_000;

export const chartexConfigured = () => !!process.env.CHARTEX_APP_ID?.trim() && !!process.env.CHARTEX_APP_TOKEN?.trim();

/** Fallo de la API de Chartex (sin datos de la clave en el mensaje). */
export class ChartexError extends Error {
  constructor(message: string, public readonly status: number | null) {
    super(message);
  }
}

/** Petición a Chartex. Devuelve el estado y el JSON; 404 no lanza (cuenta que Chartex no tiene). */
async function call(method: "GET" | "POST", path: string, opts: { query?: Record<string, string | number>; body?: unknown } = {}): Promise<{ status: number; json: unknown }> {
  const id = process.env.CHARTEX_APP_ID?.trim();
  const token = process.env.CHARTEX_APP_TOKEN?.trim();
  if (!id || !token) throw new ScrapeError("CHARTEX_APP_ID / CHARTEX_APP_TOKEN no configurados", "no_token");
  const url = new URL(`${BASE}${path}`);
  for (const [k, v] of Object.entries(opts.query ?? {})) url.searchParams.set(k, String(v));
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: { Accept: "application/json", "X-APP-ID": id, "X-APP-TOKEN": token, ...(opts.body ? { "Content-Type": "application/json" } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (e) {
    throw new ChartexError(`Chartex sin respuesta: ${e instanceof Error ? e.message : String(e)}`, null);
  }
  const json = (await res.json().catch(() => null)) as unknown;
  if (res.ok || res.status === 404) return { status: res.status, json };
  const detail = typeof json === "object" && json ? JSON.stringify(json).slice(0, 200) : "";
  const why: Record<number, string> = {
    401: "credenciales que faltan o no son válidas (X-APP-ID / X-APP-TOKEN)",
    403: "credenciales no válidas o sin peticiones disponibles en el plan",
    424: "TikTok no ha devuelto los datos; se reintenta más tarde",
    429: "límite de peticiones superado (1.000 por minuto)",
  };
  throw new ChartexError(`Chartex ${res.status}: ${why[res.status] ?? "error"} ${detail}`.trim(), res.status);
}

const userPath = (handle: string) => `/tiktok/accounts/${encodeURIComponent(handle.replace(/^@/, "").toLowerCase())}`;

/**
 * Da de alta la cuenta en Chartex o activa su seguimiento diario (follower data y todos sus vídeos). Es idempotente:
 * si ya se sigue, no cambia nada. Devuelve el estado HTTP (201 = recién añadida).
 */
export async function trackTikTokAccount(handle: string): Promise<number> {
  const r = await call("POST", "/tiktok/accounts/add/", { body: { identifier: handle.replace(/^@/, "").toLowerCase() } });
  return r.status;
}

/**
 * Pide a Chartex que actualice ya la cuenta con TikTok (después de publicar o al medir). Devuelve los seguidores en
 * vivo, o null si TikTok no responde (424) o falla: es solo una ayuda, nunca lanza.
 */
async function refreshTikTokAccount(handle: string): Promise<number | null> {
  const r = await call("POST", `${userPath(handle)}/refresh/`).catch(() => null);
  return r && r.status !== 404 ? chartexRefreshFollowers(r.json) : null;
}

const VIDEO_QUERY = { sort_by: "tiktok_video_create_date", order: "desc", limit: 60 } as const;
/** Esperas tras el refresco hasta que Chartex escribe las views nuevas (en las pruebas, menos de 5 s). */
const REFRESH_POLL_MS = [2500, 2500, 3000, 4000];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Huella de las views de los vídeos para saber si el refresco ya las ha cambiado. */
const viewsSignature = (json: unknown) => chartexItems(json).map((it) => `${(it as Record<string, unknown>).tiktok_video_id}:${(it as Record<string, unknown>).tiktok_video_views}`).join(",");

/**
 * Vídeos de la cuenta con las views recién refrescadas (24/11/2026). El refresco de Chartex pone al momento los
 * seguidores, pero las views de los vídeos las escribe unos segundos después: leerlas justo tras el refresco daba las
 * de antes y «Releer» no cambiaba la mediana. Se leen antes y después del refresco y, si el refresco fue de verdad
 * nuevo, se vuelve a leer hasta que cambian (como mucho unos 12 s). Si Chartex ya tenía un refresco reciente (lo
 * devuelve con su hora de entonces), lo guardado ya está al día y no se espera.
 */
async function freshVideoStatistics(handle: string): Promise<{ status: number; json: unknown; live: number | null }> {
  const before = await call("GET", `${userPath(handle)}/video-statistics/`, { query: VIDEO_QUERY });
  if (before.status === 404) return { ...before, live: null };
  const startedAt = Date.now();
  const r = await call("POST", `${userPath(handle)}/refresh/`).catch(() => null);
  if (!r || r.status === 404) return { ...before, live: null };
  const live = chartexRefreshFollowers(r.json);
  const refreshedAt = Date.parse(String((chartexData(r.json) as Record<string, unknown> | null)?.refreshed_at ?? ""));
  // Refresco reutilizado (de hace más de un minuto): lo de antes ya era lo refrescado.
  if (Number.isFinite(refreshedAt) && refreshedAt < startedAt - 60_000) return { ...before, live };
  const sig = viewsSignature(before.json);
  let latest = before;
  for (const wait of REFRESH_POLL_MS) {
    await sleep(wait);
    const now = await call("GET", `${userPath(handle)}/video-statistics/`, { query: VIDEO_QUERY }).catch(() => null);
    if (!now || now.status === 404) break;
    latest = now;
    if (viewsSignature(now.json) !== sig) break;
  }
  return { ...latest, live };
}

const PENDING = "Estamos dando de alta la cuenta en nuestro medidor. Vuelve a intentarlo en una hora.";

/** Metadatos de la cuenta; si Chartex no la tiene, la da de alta y lanza ScrapeError("pending"). */
async function accountMetadata(handle: string): Promise<unknown> {
  const meta = await call("GET", `${userPath(handle)}/metadata/`);
  if (meta.status !== 404) return meta.json;
  await trackTikTokAccount(handle).catch(() => undefined);
  throw new ScrapeError(PENDING, "pending");
}

/** Mide un perfil de TikTok: seguidores, bio y mediana de views (los 60 vídeos más recientes, como hacía Apify). */
export async function measureTikTokProfile(handle: string, params: PricingParams = DEFAULT_PRICING) {
  const metadata = await accountMetadata(handle);
  // Seguimiento diario de la cuenta: sin él Chartex solo guarda cifras básicas y no actualizaría sus vídeos.
  await trackTikTokAccount(handle).catch(() => undefined);
  // Refresco con TikTok antes de medir: Chartex guarda el perfil de vez en cuando y las views una vez al día (17/11/2026);
  // las views refrescadas tardan unos segundos en aparecer (freshVideoStatistics, 24/11/2026). Si TikTok no responde,
  // se sigue con lo guardado.
  const videos = await freshVideoStatistics(handle);
  if (videos.status === 404) throw new ScrapeError(PENDING, "pending");
  const live = videos.live;
  const profile = parseChartexProfile(metadata, videos.json, handle);
  if (profile.videos.length === 0) throw new ScrapeError(profile.privateAccount ? "La cuenta es privada" : "No se han encontrado vídeos públicos en ese perfil", "no_data");
  return { followers: live ?? profile.followers, bio: profile.bio, raw: profile.raw, avatarUrl: profile.avatarUrl, userId: profile.userId, ...summarizeVideos(profile.videos, params) };
}

/** Bio pública de una cuenta de TikTok (null si no se puede leer). */
export async function fetchTikTokBioChartex(handle: string): Promise<string | null> {
  try {
    const meta = chartexData(await accountMetadata(handle));
    const bio = meta && typeof meta === "object" ? (meta as Record<string, unknown>).bio : null;
    return typeof bio === "string" ? bio : null;
  } catch {
    return null;
  }
}

/** Páginas como mucho por cuenta y lectura (100 vídeos por página). */
const MAX_PAGES = 3;

/** Enlace que no se ha podido leer entero (paginación sin agotar o sin tiempo): error puntual, nunca «no encontrado». */
const inconclusive = (message: string): PostStats => ({ found: false, error: message });
const deferredMsg = (handle: string) => `Lectura aplazada: no dio tiempo a leer la cuenta @${handle} en esta pasada; se vuelve a leer en la siguiente.`;

/**
 * Lee los vídeos de una cuenta que cubren los enlaces (por la fecha del id) y los empareja. `deadline` (ms) es el
 * plazo de la tarea programada: se comprueba antes de cada página.
 *
 * Solo se puede decir que un vídeo no está si se ha leído la lista entera (auditoría 01/12/2026): si se llega a
 * MAX_PAGES con más páginas pendientes, o se acaba el tiempo, los enlaces que falten vuelven como error (inconclusos)
 * y no como «no encontrado», que con dos lecturas daría el vídeo por retirado y anularía el pago y el bonus.
 */
async function postsOfAccount(handle: string, links: ParsedVideoLink[], deadline = Infinity): Promise<Map<string, PostStats>> {
  const window = dateWindow(links);
  const query: Record<string, string | number> = { sort_by: "tiktok_video_create_date", order: "desc", limit: 100 };
  if (window) Object.assign(query, { min_create_date: window.min, max_create_date: window.max });
  const items: unknown[] = [];
  // null = lista leída entera (o todos los enlaces encontrados); si no, motivo por el que los que falten son inconclusos.
  let incomplete: string | null = null;
  for (let page = 1; ; page++) {
    if (page > MAX_PAGES) {
      incomplete = `Chartex tiene más de ${MAX_PAGES * 100} vídeos de @${handle} en esas fechas y no se han leído todos: no se puede saber si falta.`;
      break;
    }
    if (Date.now() >= deadline) {
      incomplete = deferredMsg(handle);
      break;
    }
    const r = await call("GET", `${userPath(handle)}/video-statistics/`, { query: { ...query, page } });
    if (r.status === 404) {
      // Cuenta que Chartex no tiene: se da de alta y se reintenta (no es «no encontrado»: eso quitaría pagos).
      await trackTikTokAccount(handle).catch(() => undefined);
      return new Map(links.map((l) => [l.url, { found: false, error: `Chartex no tenía la cuenta @${handle}: la hemos dado de alta y se vuelve a leer más tarde.` }]));
    }
    items.push(...chartexItems(r.json));
    const ids = new Set(items.map((it) => String((it as Record<string, unknown>).tiktok_video_id ?? "")));
    if (links.every((l) => l.externalId && ids.has(l.externalId)) || !chartexHasNext(r.json)) break;
  }
  const { posts, missingRecent } = matchChartexPosts(links, items, handle);
  if (incomplete) {
    for (const [url, p] of posts) if (!p.found && (!p.error || p.error === CHARTEX_VIDEO_MISSING)) posts.set(url, inconclusive(incomplete));
    return posts;
  }
  if (missingRecent) await refreshTikTokAccount(handle);
  // Algún vídeo antiguo que no aparece: se asegura el seguimiento diario (cuentas que Chartex tenía sin seguir).
  else if ([...posts.values()].some((p) => p.error === CHARTEX_VIDEO_MISSING)) await trackTikTokAccount(handle).catch(() => undefined);
  return posts;
}

/**
 * Lee varios vídeos de TikTok con Chartex, agrupados por cuenta. Devuelve enlace → datos. Credenciales que fallan
 * (401/403) lanzan, como un fallo de Apify; un fallo con una cuenta concreta deja sus enlaces como error puntual.
 * `maxSecs`: tiempo que deja la tarea programada; se comprueba antes de cada cuenta y de cada página, y lo que no da
 * tiempo a leer vuelve como error «aplazado» (no como «no encontrado»).
 */
export async function fetchTikTokPosts(links: ParsedVideoLink[], opts: { maxSecs?: number } = {}): Promise<Map<string, PostStats>> {
  const deadline = opts.maxSecs != null ? Date.now() + Math.max(0, opts.maxSecs) * 1000 : Infinity;
  const out = new Map<string, PostStats>();
  const byHandle = new Map<string, ParsedVideoLink[]>();
  for (const link of links) {
    if (!link.handle || !link.externalId) out.set(link.url, { found: false, error: "Enlace de TikTok sin usuario o sin id: no se puede leer con Chartex." });
    else byHandle.set(link.handle, [...(byHandle.get(link.handle) ?? []), link]);
  }
  const groups = [...byHandle.entries()];
  let next = 0;
  const worker = async () => {
    while (next < groups.length) {
      const [handle, list] = groups[next++];
      if (Date.now() >= deadline) {
        for (const l of list) out.set(l.url, inconclusive(deferredMsg(handle)));
        continue;
      }
      try {
        for (const [url, post] of await postsOfAccount(handle, list, deadline)) out.set(url, post);
      } catch (e) {
        if (e instanceof ChartexError && (e.status === 401 || e.status === 403)) throw e;
        if (e instanceof ScrapeError) throw e;
        const message = e instanceof Error ? e.message : String(e);
        for (const l of list) out.set(l.url, { found: false, error: message.slice(0, 300) });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, groups.length) }, worker));
  return out;
}

/**
 * Estadísticas diarias de la canción de un sound de TikTok desde `startDate` (YYYY-MM-DD): vídeos nuevos y views en
 * TikTok y streams en Spotify. Chartex llega a la canción desde el id del sound. null si no la tiene.
 */
export async function songDailyStats(soundId: string, startDate: string): Promise<{ songName: string | null; days: SoundDay[] } | null> {
  const r = await call("GET", `/songs/${encodeURIComponent(soundId)}/tiktok/stats/all/`, { query: { mode: "daily", start_date: startDate } });
  if (r.status === 404) return null;
  const parsed = parseSongDaily(r.json);
  return parsed.days.length ? parsed : null;
}
