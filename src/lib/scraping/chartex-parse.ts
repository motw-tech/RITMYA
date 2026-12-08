import type { PostStats } from "@/lib/publication";
import type { VideoStat } from "@/lib/pricing";
import type { ParsedVideoLink } from "@/lib/video-links";

/**
 * Conversión de las respuestas de la API de Chartex (TikTok) a los datos que usa la app. Sin dependencias de
 * servidor: lo usan chartex.ts y los tests.
 *
 * Endpoints (https://chartex.com/apidocs):
 *  · GET /tiktok/accounts/{usuario}/metadata/          → seguidores (username_total_followers), bio, cuenta privada.
 *  · GET /tiktok/accounts/{usuario}/video-statistics/  → vídeos de la cuenta: views, likes, comentarios, compartidos,
 *    sonido, descripción y fecha (formatted_create_date, solo el día).
 *
 * Lo que Chartex NO da y Apify sí (no se inventa):
 *  · hashtags como lista: se sacan del texto de la descripción;
 *  · hora de publicación: solo el día; la hora exacta se saca del id del vídeo (TikTok la lleva dentro);
 *  · si el sonido es original o una canción (musicOriginal): no viene, así que el resumen del perfil no lo cuenta;
 *  · el usuario del autor en cada vídeo: es el de la cuenta que se consulta.
 */

type AnyRecord = Record<string, unknown>;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);
const get = (o: unknown, k: string): unknown => (o && typeof o === "object" ? (o as AnyRecord)[k] : undefined);

/** `data` de una respuesta de Chartex ({ data: … }). */
export const chartexData = (json: unknown): unknown => get(json, "data");

/** Elementos de una respuesta paginada ({ data: { count, next, items } }). */
export function chartexItems(json: unknown): AnyRecord[] {
  const items = get(chartexData(json), "items");
  return Array.isArray(items) ? items.filter((x): x is AnyRecord => !!x && typeof x === "object") : [];
}

/** ¿Hay otra página? (Chartex devuelve la URL de la siguiente en `next`). */
export const chartexHasNext = (json: unknown): boolean => !!str(get(chartexData(json), "next"));

/**
 * Fecha de publicación que lleva dentro el id de un vídeo de TikTok (los 32 bits altos son los segundos Unix).
 * Null si el id no es un número o la fecha no tiene sentido (antes de 2016 o en el futuro).
 */
export function tiktokIdDate(id: string | null | undefined, now: Date = new Date()): Date | null {
  if (!id || !/^\d{15,25}$/.test(id)) return null;
  const secs = Number(BigInt(id) >> BigInt(32));
  const d = new Date(secs * 1000);
  return secs > 1_451_606_400 && d.getTime() <= now.getTime() + 86_400_000 ? d : null;
}

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

/** «25 Aug 2026» (formatted_create_date) → medianoche UTC de ese día. También admite fechas ISO. */
export function parseChartexDate(v: unknown): Date | null {
  const s = str(v);
  if (!s) return null;
  const m = s.match(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4})$/);
  if (m) {
    const month = MONTHS[m[2].toLowerCase()];
    return month == null ? null : new Date(Date.UTC(Number(m[3]), month, Number(m[1])));
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** Fecha de un vídeo: la del id (con hora) y, si no, el día que da Chartex. */
export const chartexVideoDate = (item: unknown, now: Date = new Date()): Date | null =>
  tiktokIdDate(str(get(item, "tiktok_video_id")), now) ?? parseChartexDate(get(item, "formatted_create_date"));

/** Hashtags del texto de la descripción (sin #, en minúsculas, sin repetir). */
export function hashtagsFromText(text: string | null | undefined): string[] {
  if (!text) return [];
  const out = new Set<string>();
  for (const m of text.matchAll(/#([\p{L}\p{N}_]+)/gu)) out.add(m[1].toLowerCase());
  return [...out];
}

const description = (item: unknown) => str(get(item, "tiktok_video_description")) ?? str(get(item, "description"));

/**
 * Id numérico del usuario de TikTok en una respuesta de Chartex (metadatos de la cuenta o un vídeo), N1/A7 06/12/2026.
 * La documentación de Chartex no fija el nombre del campo, así que se aceptan los habituales; solo un número (los ids
 * de usuario de TikTok lo son). Null si no viene: entonces la cuenta se compara por el @.
 */
export function chartexUserId(o: unknown): string | null {
  for (const k of ["tiktok_user_id", "tiktok_author_id", "author_id", "user_id", "username_id", "uid"]) {
    const v = str(get(o, k));
    if (v && /^\d{5,25}$/.test(v)) return v;
  }
  return null;
}

/**
 * Publicidad o colaboración pagada según la descripción (Chartex no da la etiqueta de TikTok):
 * - hashtags de publicidad (#ad, #publi, #colab…);
 * - hashtags de marca que terminan en partner, sponsor, collab, ambassador… (#BASEDpartner, #NikeAmbassador; 24/11/2026);
 * - textos de colaboración pagada y códigos de descuento («usa mi código SERGIO10», «use code…»).
 */
export function isAdText(text: string | null | undefined): boolean {
  if (!text) return false;
  return /#(ad|ads|publi|publicidad|anuncio|patrocinado|patrocinio|sponsored|sponsor|colaboraci[oó]n|colab|collab|partner|paidpartnership|colaboracionpagada)(?![\p{L}\p{N}_])/iu.test(text) ||
    /#[\p{L}\p{N}_]*(partners?|sponsor|sponsored|patrocinado|patrocinador|collab|colab|ambassador|embajador|embajadora)(?![\p{L}\p{N}_])/iu.test(text) ||
    /colaboraci[oó]n pagada|paid partnership|contenido patrocinado|c[oó]digo de descuento|discount code/i.test(text) ||
    // «usa mi código SERGIO10»: el código en mayúsculas o cifras (no «con el código postal»).
    /(?<![\p{L}\p{N}_])([Uu]sa|[Uu]se|[Cc]on) (mi |my |el )?([Cc][oó]digo|[Cc]ode) [\p{Lu}\p{N}_]{3,}(?![\p{L}\p{N}_])/u.test(text);
}

/** Vídeo de Chartex → PostStats (null si no trae id). `handle`: la cuenta consultada. */
export function chartexVideoToPost(item: unknown, handle: string, now: Date = new Date()): (PostStats & { externalId: string }) | null {
  const id = str(get(item, "tiktok_video_id"));
  if (!id) return null;
  const user = handle.replace(/^@/, "").toLowerCase();
  const caption = description(item);
  return {
    found: true,
    externalId: id,
    url: str(get(item, "tiktok_video_url")) ?? `https://www.tiktok.com/@${user}/video/${id}`,
    handle: str(get(item, "username"))?.toLowerCase() ?? user,
    authorId: chartexUserId(item),
    views: num(get(item, "tiktok_video_views")),
    likes: num(get(item, "tiktok_video_likes")),
    comments: num(get(item, "tiktok_video_comments")),
    shares: num(get(item, "tiktok_video_shares")),
    publishedAt: chartexVideoDate(item, now),
    caption,
    hashtags: hashtagsFromText(caption),
    musicId: str(get(item, "tiktok_sound_id")),
    musicTitle: str(get(item, "tiktok_name_of_sound")),
  };
}

/**
 * Vídeo de Chartex con los nombres de campo de Apify, para guardarlo en `raw` de la cuenta: así el resumen del perfil
 * para el artista (summarizeTikTokProfile) sigue funcionando igual. Lo que Chartex no da no se rellena.
 */
export function chartexVideoToRaw(item: unknown, handle: string, now: Date = new Date()): AnyRecord | null {
  const post = chartexVideoToPost(item, handle, now);
  if (!post) return null;
  const duration = num(get(item, "duration"));
  return {
    source: "chartex",
    id: post.externalId,
    webVideoUrl: post.url,
    text: post.caption,
    playCount: post.views,
    diggCount: post.likes,
    commentCount: post.comments,
    shareCount: post.shares,
    collectCount: num(get(item, "tiktok_video_saves")),
    createTimeISO: post.publishedAt?.toISOString() ?? null,
    videoMeta: duration != null ? { duration } : undefined,
    hashtags: (post.hashtags ?? []).map((name) => ({ name })),
    musicMeta: { musicId: post.musicId, musicName: post.musicTitle },
    authorMeta: { name: post.handle },
  };
}

export interface ChartexProfile {
  followers: number | null;
  bio: string | null;
  /** Foto de perfil (username_avatar_url): enlace firmado del CDN de TikTok que caduca en días. */
  avatarUrl: string | null;
  /** Id numérico del usuario de TikTok (chartexUserId), si Chartex lo da. */
  userId: string | null;
  privateAccount: boolean;
  videos: VideoStat[];
  raw: AnyRecord[];
}

/**
 * Foto de perfil que se puede descargar: solo https y de los dominios del CDN de TikTok (tiktokcdn.com, tiktokcdn-eu.com,
 * tiktokcdn-us.com…). Cualquier otra cosa, null: el servidor no descarga URLs arbitrarias.
 */
export function tiktokAvatarUrl(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 2000) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && /(^|\.)tiktokcdn(-[a-z]{2,3})?\.com$/i.test(u.hostname) ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Metadatos + vídeos de una cuenta → seguidores, bio, foto y lista de vídeos con views y fecha. */
export function parseChartexProfile(metadataJson: unknown, videosJson: unknown, handle: string, now: Date = new Date()): ChartexProfile {
  const meta = chartexData(metadataJson);
  const videos: VideoStat[] = [];
  const raw: AnyRecord[] = [];
  for (const item of chartexItems(videosJson)) {
    const views = num(get(item, "tiktok_video_views"));
    const publishedAt = chartexVideoDate(item, now);
    if (views != null && publishedAt) videos.push({ views, publishedAt, song: !!str(get(item, "song_name")), ad: isAdText(description(item)) });
    const r = chartexVideoToRaw(item, handle, now);
    if (r) raw.push(r);
  }
  return {
    followers: num(get(meta, "username_total_followers")),
    bio: typeof get(meta, "bio") === "string" ? (get(meta, "bio") as string) : null,
    avatarUrl: tiktokAvatarUrl(get(meta, "username_avatar_url")),
    userId: chartexUserId(meta),
    privateAccount: get(meta, "private_account") === true,
    videos,
    raw,
  };
}

/**
 * Seguidores en vivo de POST /tiktok/accounts/{usuario}/refresh/ ({ data: { total_followers, refreshed_at } }).
 * Chartex guarda el perfil (username_total_followers de /metadata/) solo de vez en cuando —hay cuentas con meses de
 * retraso (17/11/2026: @yvng_luks, 60.276 del 29/08 frente a 72.083 en TikTok)—; el refresco lo pide a TikTok en el
 * momento. null si no viene un número.
 */
export const chartexRefreshFollowers = (json: unknown): number | null => num(get(chartexData(json), "total_followers"));

/** Error de una publicación de fotos que Chartex no devuelve (no cuenta como «no encontrada», ver matchChartexPosts). */
export const CHARTEX_PHOTO_MISSING = "Chartex no ha devuelto esta publicación de fotos: no se pueden leer sus views ahora mismo.";

/**
 * Error de un vídeo antiguo que Chartex no devuelve en la lista de la cuenta (08/12/2026). Que Chartex no lo tenga no
 * prueba que se haya borrado: dos lecturas así lo daban por retirado y anulaban el pago y el bonus de vídeos que seguían
 * publicados. Es un fallo pasajero; solo la lectura directa por la URL (Apify, ver apify-posts.ts) puede confirmar que ya
 * no existe.
 */
export const CHARTEX_VIDEO_MISSING = "Chartex no devuelve este vídeo en la lista de la cuenta: se comprueba por la URL antes de darlo por retirado.";

/** Horas que se espera a que Chartex tenga un vídeo nuevo antes de darlo por no encontrado. */
export const CHARTEX_NEW_VIDEO_GRACE_H = 72;

/** Ventana de fechas (YYYY-MM-DD, con un día de margen) que cubre los vídeos de los enlaces, por el id. */
export function dateWindow(links: ParsedVideoLink[], now: Date = new Date()): { min: string; max: string } | null {
  const dates = links.map((l) => tiktokIdDate(l.externalId, now)).filter((d): d is Date => !!d);
  if (!dates.length) return null;
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  return { min: day(Math.min(...dates.map((d) => d.getTime())) - 86_400_000), max: day(Math.max(...dates.map((d) => d.getTime())) + 86_400_000) };
}

/**
 * Empareja los enlaces de una cuenta con los vídeos que devuelve Chartex. Un vídeo que no está:
 *  · si se publicó hace menos de CHARTEX_NEW_VIDEO_GRACE_H horas (o no se sabe cuándo) → error puntual (se reintenta):
 *    Chartex actualiza las cuentas una vez al día y puede no tenerlo todavía;
 *  · si es más antiguo → error CHARTEX_VIDEO_MISSING (08/12/2026): nunca «no encontrado», que con dos lecturas lo
 *    daría por retirado; lo confirma la lectura por la URL;
 *  · si es una publicación de fotos (…/photo/…, A1 06/12/2026) → siempre error puntual: no está confirmado que Chartex
 *    devuelva los carruseles en la lista de vídeos de la cuenta, y darla por no encontrada la marcaría como retirada.
 * `missingRecent` dice si conviene pedir a Chartex que refresque la cuenta.
 */
export function matchChartexPosts(links: ParsedVideoLink[], items: unknown[], handle: string, now: Date = new Date()): { posts: Map<string, PostStats>; missingRecent: boolean } {
  const byId = new Map<string, PostStats & { externalId: string }>();
  for (const it of items) {
    const p = chartexVideoToPost(it, handle, now);
    if (p) byId.set(p.externalId, p);
  }
  const posts = new Map<string, PostStats>();
  let missingRecent = false;
  for (const link of links) {
    const hit = link.externalId ? byId.get(link.externalId) : undefined;
    if (hit) {
      posts.set(link.url, hit);
      continue;
    }
    if (link.kind === "photo") {
      posts.set(link.url, { found: false, error: CHARTEX_PHOTO_MISSING });
      continue;
    }
    const at = tiktokIdDate(link.externalId, now);
    const recent = !at || now.getTime() - at.getTime() < CHARTEX_NEW_VIDEO_GRACE_H * 3_600_000;
    if (recent) {
      missingRecent = true;
      posts.set(link.url, { found: false, error: "Chartex todavía no tiene este vídeo (actualiza las cuentas una vez al día)." });
    } else posts.set(link.url, { found: false, error: CHARTEX_VIDEO_MISSING });
  }
  return { posts, missingRecent };
}

/* ---------- Estadísticas diarias de la canción de un sound (informe de campaña, 16/11/2026) ---------- */

/** Un día de la canción: vídeos nuevos y views en TikTok (de todos sus sounds) y streams en Spotify. */
export interface SoundDay {
  date: string;
  creates: number | null;
  views: number | null;
  streams: number | null;
}

/**
 * GET /songs/{sound}/tiktok/stats/all/?mode=daily → días con creaciones, views y streams. Chartex da a veces
 * creaciones negativas (correcciones de su recuento): cuentan como 0. La popularidad de Spotify no se usa (16/11/2026).
 */
export function parseSongDaily(json: unknown): { songName: string | null; days: SoundDay[] } {
  const data = chartexData(json);
  const stats = get(data, "statistics");
  const days: SoundDay[] = [];
  for (const row of Array.isArray(stats) ? stats : []) {
    const date = str(get(row, "date"));
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const creates = num(get(row, "tiktok-creates"));
    days.push({ date, creates: creates == null ? null : Math.max(0, creates), views: num(get(row, "tiktok-video-views")), streams: num(get(row, "spotify-streams")) });
  }
  days.sort((a, b) => a.date.localeCompare(b.date));
  return { songName: str(get(data, "song_name")), days };
}
