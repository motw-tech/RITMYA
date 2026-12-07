import { platformLabel, type ProductPlatform } from "@/lib/platforms";
import { parseVideoLink, tiktokEmbedId, tiktokPostUrl, type PostKind } from "@/lib/video-links";

/**
 * Lectura de usuarios y enlaces de TikTok, Instagram y YouTube (#113, #37, #290). Sin dependencias de servidor:
 * se usa en las acciones y se puede probar con vitest.
 */

/** Error con un mensaje listo para enseñar al creador. */
export class HandleError extends Error {}

const HOSTS: Record<ProductPlatform, RegExp> = {
  tiktok: /(^|\.)tiktok\.com$/,
  instagram: /(^|\.)instagram\.com$/,
  youtube: /(^|\.)(youtube\.com|youtu\.be)$/,
};

const RULES: Record<ProductPlatform, { re: RegExp; text: string }> = {
  tiktok: { re: /^[a-z0-9._]{2,24}$/, text: "Un usuario de TikTok tiene de 2 a 24 letras, números, puntos o guiones bajos." },
  instagram: { re: /^[a-z0-9._]{1,30}$/, text: "Un usuario de Instagram tiene hasta 30 letras, números, puntos o guiones bajos." },
  youtube: { re: /^[a-z0-9._-]{3,30}$/, text: "Escribe tu @usuario de YouTube (lo ves en tu canal, debajo del nombre)." },
};

/** Identificador de canal de YouTube (UC + 22 caracteres): distingue mayúsculas. */
export const YT_CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;

const INSTAGRAM_RESERVED = new Set(["p", "reel", "reels", "tv", "stories", "explore", "accounts", "direct", "share"]);

const INSTAGRAM_SHARE_ERROR = "No hemos podido abrir ese enlace de Instagram. Vuelve a intentarlo o pega la dirección completa del reel (instagram.com/reel/…).";

function toUrl(raw: string): URL | null {
  const s = raw.trim();
  if (!/^(https?:\/\/)?([a-z0-9-]+\.)*(tiktok\.com|instagram\.com|youtube\.com|youtu\.be)(\/|$)/i.test(s)) return null;
  try {
    return new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
}

/**
 * Usuario normalizado a partir de "@usuario", "usuario" o el enlace al perfil. En minúsculas (salvo los ids de
 * canal de YouTube). Lanza HandleError con un mensaje claro si no se puede interpretar.
 */
export function normalizeHandle(platform: ProductPlatform | string, input: string): string {
  if (platform !== "tiktok" && platform !== "instagram" && platform !== "youtube") throw new HandleError("Elige TikTok, Instagram o YouTube.");
  let h = input.trim();
  const url = toUrl(h);
  if (url) {
    const host = url.hostname.toLowerCase();
    if (!HOSTS[platform].test(host)) throw new HandleError(`Ese enlace no es de ${platform === "tiktok" ? "TikTok" : platform === "instagram" ? "Instagram" : "YouTube"}.`);
    const parts = url.pathname.split("/").filter(Boolean);
    if (platform === "tiktok") {
      if (/^(vm|vt)\./.test(host)) throw new HandleError("No hemos podido abrir ese enlace corto de TikTok. Escribe tu @usuario o pega el enlace a tu perfil (tiktok.com/@usuario).");
      const at = parts.find((p) => p.startsWith("@"));
      if (!at) throw new HandleError("Pega el enlace a tu perfil (tiktok.com/@usuario) o escribe tu @usuario.");
      h = at;
    } else if (platform === "instagram") {
      const first = (parts[0] ?? "").toLowerCase();
      if (!first || INSTAGRAM_RESERVED.has(first)) throw new HandleError("Pega el enlace a tu perfil (instagram.com/usuario), no a una publicación.");
      h = parts[0];
    } else {
      if (host.endsWith("youtu.be")) throw new HandleError("Ese es el enlace de un vídeo. Escribe tu @usuario de YouTube.");
      const first = parts[0] ?? "";
      if (first.startsWith("@")) h = first;
      else if (first === "channel" && parts[1] && YT_CHANNEL_ID.test(parts[1])) return parts[1];
      else throw new HandleError("Usa el enlace de tu canal con @usuario (youtube.com/@usuario) o escribe tu @usuario.");
    }
  }
  try {
    h = decodeURIComponent(h);
  } catch {
    /* se valida tal cual */
  }
  h = h.replace(/^@/, "");
  if (platform === "youtube" && YT_CHANNEL_ID.test(h)) return h;
  h = h.toLowerCase();
  if (!RULES[platform].re.test(h)) throw new HandleError(RULES[platform].text);
  return h;
}

export function profileUrl(platform: ProductPlatform | string, handle: string): string {
  switch (platform) {
    case "tiktok":
      return `https://www.tiktok.com/@${handle}`;
    case "instagram":
      return `https://www.instagram.com/${handle}/`;
    case "youtube":
      return YT_CHANNEL_ID.test(handle) ? `https://www.youtube.com/channel/${handle}` : `https://www.youtube.com/@${handle}`;
    default:
      return "";
  }
}

export type VideoLink =
  | { ok: true; platform: ProductPlatform; key: string; url: string; handle: string | null; kind?: PostKind | null }
  | { ok: false; error: string };

/**
 * Enlace de un vídeo publicado: solo https en tiktok.com, instagram.com o youtube.com/youtu.be, con la forma de
 * un vídeo (no un perfil ni otra web). Devuelve la URL canónica, la clave única ("tiktok:7234…") y, si el enlace lo
 * lleva, el usuario para compararlo con la cuenta vinculada.
 */
export function parseVideoUrl(raw: string): VideoLink {
  const s = raw.trim();
  if (!s) return { ok: false, error: "Pega el enlace del vídeo." };
  if (!/^https?:\/\//i.test(s) && !/^([a-z0-9-]+\.)*(tiktok\.com|instagram\.com|youtube\.com|youtu\.be)\//i.test(s)) {
    return { ok: false, error: "Pega el enlace completo del vídeo (empieza por https://)." };
  }
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return { ok: false, error: "Ese enlace no es válido." };
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { ok: false, error: "Ese enlace no es válido." };
  const host = u.hostname.toLowerCase();
  const parts = u.pathname.split("/").filter(Boolean);

  if (HOSTS.tiktok.test(host)) {
    if (/^(vm|vt)\./.test(host) || parts[0] === "t") return { ok: false, error: "No hemos podido abrir ese enlace corto de TikTok. Vuelve a intentarlo o pega la dirección completa (tiktok.com/@usuario/video/…)." };
    const at = parts[0] ?? "";
    const lower = parts.map((p) => p.toLowerCase());
    // Formas sin usuario del mismo vídeo (M6): /v/<id>.html, /embed/v2/<id>, /embed/<id>. Con su clave (si no, el mismo
    // vídeo se podía cobrar dos veces pegándolo de otra forma); el usuario lo pone la cuenta vinculada al enviarlo.
    const embedId = tiktokEmbedId(lower, parts);
    if (embedId) return { ok: true, platform: "tiktok", key: `tiktok:${embedId}`, url: tiktokPostUrl(null, null, embedId), handle: null, kind: null };
    // …/video/… o …/photo/… (carruseles de fotos, 06/12/2026): la clave es el id de la publicación en los dos casos (TikTok
    // usa la misma numeración), así una publicación no se puede usar dos veces aunque se pegue con la otra forma (N2).
    // Sin distinguir mayúsculas (M6) y con el usuario escrito (L-V4: «@» solo no es un usuario).
    if (!at.startsWith("@") || at.length < 2 || (lower[1] !== "video" && lower[1] !== "photo") || !/^\d{6,25}$/.test(parts[2] ?? "")) return { ok: false, error: "Pega el enlace de un vídeo o una publicación de fotos de TikTok (tiktok.com/@usuario/video/… o …/photo/…)." };
    const handle = at.slice(1).toLowerCase();
    const kind: PostKind = lower[1] === "photo" ? "photo" : "video";
    return { ok: true, platform: "tiktok", key: `tiktok:${parts[2]}`, url: `https://www.tiktok.com/@${handle}/${kind}/${parts[2]}`, handle, kind };
  }
  if (HOSTS.instagram.test(host)) {
    // instagram.com/share/reel/<token>/ («Copiar enlace» de la app, M5): el token no es el shortcode. Se abre al pegarlo
    // (expandShortVideoUrl); si llega aquí es que no se ha podido abrir.
    if ((parts[0] ?? "").toLowerCase() === "share") return { ok: false, error: INSTAGRAM_SHARE_ERROR };
    // /reel/CODE, /reels/CODE, /p/CODE o /usuario/reel/CODE
    const i = parts.findIndex((p) => p === "reel" || p === "reels" || p === "p");
    const code = i >= 0 ? parts[i + 1] : undefined;
    if (!code || !/^[A-Za-z0-9_-]{5,40}$/.test(code) || i > 1) return { ok: false, error: "Pega el enlace de un reel de Instagram (instagram.com/reel/…)." };
    const handle = i === 1 && !INSTAGRAM_RESERVED.has(parts[0].toLowerCase()) ? parts[0].toLowerCase() : null;
    const kind = parts[i] === "p" ? "p" : "reel";
    return { ok: true, platform: "instagram", key: `instagram:${code}`, url: `https://www.instagram.com/${kind}/${code}/`, handle };
  }
  if (HOSTS.youtube.test(host)) {
    let id: string | null = null;
    let shorts = false;
    if (host.endsWith("youtu.be")) id = parts[0] ?? null;
    else if (parts[0] === "shorts" || parts[0] === "live") {
      id = parts[1] ?? null;
      shorts = parts[0] === "shorts";
    } else if (parts[0] === "watch") id = u.searchParams.get("v");
    if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return { ok: false, error: "Pega el enlace de un vídeo de YouTube (youtube.com/shorts/… o youtube.com/watch?v=…)." };
    return { ok: true, platform: "youtube", key: `youtube:${id}`, url: shorts ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`, handle: null };
  }
  return { ok: false, error: "El enlace tiene que ser de TikTok, Instagram o YouTube." };
}

export type AnyVideoLink =
  | { ok: true; platform: ProductPlatform; key: string | null; url: string; handle: string | null; recognized: boolean; kind?: PostKind | null }
  | { ok: false; error: string };

/**
 * Enlace del vídeo publicado que pega el creador: la forma habitual (parseVideoUrl) o cualquier otra que la
 * verificación sepa leer (Instagram /tv/, YouTube /embed/, TikTok /embed/ o /v/…), siempre con su clave única para no
 * repetir vídeo. Desde la auditoría final (M6) lo que no se sabe leer se rechaza: antes se guardaba sin clave y, si el
 * artista lo aprobaba, se pagaba sin comprobar duplicado, cuenta ni formato. `key` siempre viene; `recognized` siempre
 * es true (se mantienen por compatibilidad).
 */
export function parseAnyVideoUrl(raw: string, platform: ProductPlatform): AnyVideoLink {
  const known = parseVideoUrl(raw);
  if (known.ok) return { ...known, recognized: true };
  const s = raw.trim();
  if (!s) return { ok: false, error: "Pega el enlace del vídeo." };
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return { ok: false, error: "Ese enlace no es válido." };
  }
  if ((u.protocol !== "https:" && u.protocol !== "http:") || !u.hostname.includes(".")) return { ok: false, error: "Ese enlace no es válido." };
  // Enlace corto de TikTok que no se ha podido abrir (llega sin expandir): sin el id no se puede verificar ni evitar que
  // se repita, y se quedaba en «enviado» para siempre (auditoría post-Joan). Se le pide que vuelva a probar o pegue el largo.
  const host = u.hostname.toLowerCase();
  if (HOSTS.tiktok.test(host) && (/^(vm|vt)\./.test(host) || u.pathname.split("/").filter(Boolean)[0] === "t")) return known;
  // Otras formas que la verificación sí lee (Instagram /tv/, YouTube /embed/ o music.youtube.com…): con su clave, la misma
  // que la forma habitual. Sin ella, el mismo vídeo se podía cobrar dos veces pegándolo con otra forma (auditoría post-Joan).
  const read = parseVideoLink(u.toString());
  if (read?.externalId && read.platform === platform) {
    return { ok: true, platform, key: `${platform}:${read.externalId}`, url: read.url, handle: read.handle, recognized: true, kind: read.kind ?? null };
  }
  // Lo que no se sabe leer ya no se guarda sin clave (M6, auditoría final): sin el id no se puede evitar que el mismo
  // vídeo se cobre dos veces ni comprobar la cuenta o el formato. En TikTok, Instagram o YouTube, el mensaje de la forma
  // que esperamos; de otra web, no vale.
  if (HOSTS[platform].test(host)) return known;
  return { ok: false, error: `El enlace tiene que ser de un vídeo de ${platformLabel(platform)}.` };
}
