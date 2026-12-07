/**
 * Enlaces de vídeos publicados (TikTok, Instagram y YouTube): red, id del vídeo y usuario si el enlace lo lleva.
 * Sin dependencias de servidor: lo usan las acciones, la verificación y los tests.
 */
export type VideoPlatform = "tiktok" | "instagram" | "youtube";

export interface ParsedVideoLink {
  platform: VideoPlatform;
  /** Id del vídeo en la red (TikTok: número; Instagram: shortcode; YouTube: id de 11 caracteres). Null en enlaces cortos de TikTok. */
  externalId: string | null;
  /** Usuario que aparece en el enlace (solo TikTok y YouTube con @), en minúsculas y sin @. */
  handle: string | null;
  /** Enlace limpio (sin parámetros de seguimiento) que se guarda y se manda a Apify. */
  url: string;
  /**
   * Formato que dice el enlace: «photo» en los carruseles de fotos de TikTok (…/photo/…, 06/12/2026), «video» en
   * …/video/…, null cuando el enlace no lo dice (cortos, Instagram, YouTube).
   */
  kind?: PostKind | null;
}

/** Formato de una publicación: vídeo o carrusel de fotos. */
export type PostKind = "video" | "photo";

export const PLATFORM_LABEL: Record<VideoPlatform, string> = { tiktok: "TikTok", instagram: "Instagram", youtube: "YouTube" };

/**
 * Id de una publicación de TikTok en las formas sin usuario (M6): /v/<id>.html (m.tiktok.com), /embed/v2/<id> y
 * /embed/<id>. `lower` son las partes de la ruta en minúsculas.
 */
export function tiktokEmbedId(lower: string[], parts: string[]): string | null {
  let id: string | null = null;
  if (lower[0] === "v" && parts.length === 2) id = parts[1].replace(/\.html$/i, "");
  else if (lower[0] === "embed" && lower[1] === "v2") id = parts[2] ?? null;
  else if (lower[0] === "embed") id = parts[1] ?? null;
  return id && /^\d{8,25}$/.test(id) ? id : null;
}

/**
 * Enlace canónico de una publicación de TikTok. Sin usuario (formas /embed/ o /v/), /embed/v2/<id>, que TikTok abre y
 * que esta misma función vuelve a leer con su id; al leerlo se usa la cuenta vinculada (withAccountHandle).
 */
export function tiktokPostUrl(handle: string | null, kind: PostKind | null | undefined, id: string): string {
  return handle ? `https://www.tiktok.com/@${handle}/${kind === "photo" ? "photo" : "video"}/${id}` : `https://www.tiktok.com/embed/v2/${id}`;
}

/**
 * El mismo enlace leído con la cuenta vinculada del creador (L-V1): Chartex lista los vídeos por cuenta y el @ del
 * enlace puede ser viejo (cambió de usuario) o faltar. Si cambia el usuario, cambia también la URL (que es la clave del
 * resultado de fetchPosts): quien la use tiene que leer el resultado con el enlace devuelto.
 */
export function withAccountHandle(link: ParsedVideoLink, handle: string | null | undefined): ParsedVideoLink {
  const h = handle?.replace(/^@/, "").toLowerCase() || null;
  if (link.platform !== "tiktok" || !h || !link.externalId || link.handle === h) return link;
  return { ...link, handle: h, url: tiktokPostUrl(h, link.kind, link.externalId) };
}

/** Analiza un enlace pegado por el creador. Devuelve null si no es un vídeo de una red admitida. */
export function parseVideoLink(raw: string): ParsedVideoLink | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase().replace(/^(www\.|m\.|vm\.|vt\.)/, "");
  const parts = u.pathname.split("/").filter(Boolean);

  if (host === "tiktok.com" || host.endsWith(".tiktok.com")) {
    // https://www.tiktok.com/@usuario/video/7234567890123456789 o …/photo/… en los carruseles de fotos (06/12/2026: se
    // miden igual, por el id de la publicación; vídeos y fotos comparten la numeración de TikTok). «video»/«photo» sin
    // distinguir mayúsculas (M6). Con el @ vacío (L-V4) el enlace se lee sin usuario: Chartex usa la cuenta vinculada.
    const lower = parts.map((p) => p.toLowerCase());
    const at = parts.findIndex((p) => p.startsWith("@"));
    const vi = lower.findIndex((p) => p === "video" || p === "photo");
    if (at >= 0 && vi > at && /^\d{8,25}$/.test(parts[vi + 1] ?? "")) {
      const handle = parts[at].slice(1).toLowerCase() || null;
      const kind: PostKind = lower[vi] === "photo" ? "photo" : "video";
      return { platform: "tiktok", externalId: parts[vi + 1], handle, url: tiktokPostUrl(handle ? parts[at].slice(1) : null, kind, parts[vi + 1]), kind };
    }
    // Otras formas del mismo vídeo (M6): m.tiktok.com/v/<id>.html, /embed/v2/<id> y /embed/<id>. Sin usuario ni formato.
    const embedId = tiktokEmbedId(lower, parts);
    if (embedId) return { platform: "tiktok", externalId: embedId, handle: null, url: tiktokPostUrl(null, null, embedId), kind: null };
    // Enlaces cortos de la app (vm.tiktok.com/ZM…/): se resuelven al verificar.
    if (/^(vm|vt)\./.test(u.hostname.toLowerCase()) && parts.length === 1) return { platform: "tiktok", externalId: null, handle: null, url: `https://${u.hostname.toLowerCase()}/${parts[0]}/` };
    return null;
  }

  if (host === "instagram.com") {
    // https://www.instagram.com/reel/SHORTCODE/ · /reels/ · /p/ · /usuario/reel/SHORTCODE/. instagram.com/share/… (M5) es
    // un enlace corto con un token, no el shortcode: se abre al pegarlo (short-links.ts); sin abrir no se sabe leer.
    if ((parts[0] ?? "").toLowerCase() === "share") return null;
    const i = parts.findIndex((p) => p === "reel" || p === "reels" || p === "p" || p === "tv");
    const code = i >= 0 ? parts[i + 1] : undefined;
    if (!code || !/^[A-Za-z0-9_-]{5,40}$/.test(code)) return null;
    return { platform: "instagram", externalId: code, handle: null, url: `https://www.instagram.com/reel/${code}/` };
  }

  if (host === "youtube.com" || host === "youtu.be" || host === "music.youtube.com") {
    let id: string | null = null;
    if (host === "youtu.be") id = parts[0] ?? null;
    else if (parts[0] === "shorts" || parts[0] === "live" || parts[0] === "embed") id = parts[1] ?? null;
    else if (parts[0] === "watch") id = u.searchParams.get("v");
    if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
    return { platform: "youtube", externalId: id, handle: null, url: parts[0] === "shorts" ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}` };
  }
  return null;
}

/**
 * Formato de publicación que pide el formato de la propuesta (campaign_applications.format, A7 de la auditoría de
 * Joan del 05/12/2026): «Fotos» → carrusel de fotos; lip sync y baile → vídeo. Null si no tiene formato.
 */
export function expectedPostKind(format: string | null | undefined): PostKind | null {
  if (format === "photo_trend") return "photo";
  if (format === "lipsync" || format === "dance_trend") return "video";
  return null;
}

/**
 * Error para el creador si el enlace es de otro formato que el de su propuesta (solo cuando el enlace lo dice: TikTok
 * …/photo/… o …/video/…). Null si cuadra o no se puede saber.
 */
export function postKindMismatch(kind: PostKind | null | undefined, format: string | null | undefined): string | null {
  const want = expectedPostKind(format);
  if (!kind || !want || kind === want) return null;
  return want === "photo"
    ? "En esta campaña participas con fotos: pega el enlace de tu publicación de fotos (tiktok.com/@usuario/photo/…), no el de un vídeo."
    : "En esta campaña participas con un vídeo: pega el enlace de tu vídeo (tiktok.com/@usuario/video/…), no el de una publicación de fotos.";
}

/** Id de la canción de TikTok de un enlace de sound (https://www.tiktok.com/music/nombre-7234567890123456789). */
export function tiktokMusicId(soundUrl: string | null | undefined): string | null {
  if (!soundUrl) return null;
  const m = soundUrl.match(/\/music\/[^/?#]*?-?(\d{10,25})(?:[/?#]|$)/);
  return m ? m[1] : null;
}

/** Id del audio de Instagram (https://www.instagram.com/reels/audio/1234567890/). */
export function instagramAudioId(soundUrl: string | null | undefined): string | null {
  if (!soundUrl) return null;
  const m = soundUrl.match(/instagram\.com\/reels?\/audio\/(\d{5,25})/);
  return m ? m[1] : null;
}

/** Hashtags normalizados (sin #, minúsculas, sin acentos) para comparar. */
export function normalizeTag(t: string): string {
  return t.trim().replace(/^#+/, "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Hashtags de un texto (#uno #dos). */
export function hashtagsIn(text: string | null | undefined): string[] {
  if (!text) return [];
  return [...text.matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => normalizeTag(m[1]));
}
