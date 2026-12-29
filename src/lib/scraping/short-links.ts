import "server-only";

const SHORT_TIKTOK = /^(vm|vt)\.tiktok\.com$/i;

/** ¿Es un enlace corto de TikTok (vm.tiktok.com/…, vt.tiktok.com/… o tiktok.com/t/…)? */
export function isShortTikTok(raw: string): boolean {
  try {
    const u = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
    const host = u.hostname.toLowerCase();
    return SHORT_TIKTOK.test(host) || (/(^|\.)tiktok\.com$/.test(host) && u.pathname.split("/").filter(Boolean)[0] === "t");
  } catch {
    return false;
  }
}

/**
 * ¿Es un enlace de «Copiar enlace» de Instagram (instagram.com/share/reel/<token>/, M5)? El token no es el shortcode del
 * reel: hay que abrirlo para saber cuál es.
 */
export function isShortInstagram(raw: string): boolean {
  try {
    const u = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
    return /(^|\.)instagram\.com$/i.test(u.hostname) && (u.pathname.split("/").filter(Boolean)[0] ?? "").toLowerCase() === "share";
  } catch {
    return false;
  }
}

/**
 * Enlace corto de TikTok (el que da «Compartir» en la app) o de Instagram (/share/…, M5) → la dirección completa del
 * vídeo, siguiendo sus redirecciones (como hace el navegador), solo dentro de la misma red. Cualquier otro enlace se
 * devuelve tal cual. Si la red no responde (o manda a otra web, como el inicio de sesión), también: el enlace sin abrir
 * se rechaza al pegarlo con el mensaje de los enlaces cortos.
 */
export async function expandShortVideoUrl(raw: string): Promise<string> {
  const instagram = isShortInstagram(raw);
  if (!instagram && !isShortTikTok(raw)) return raw;
  const isShort = instagram ? isShortInstagram : isShortTikTok;
  const sameNet = (u: string) => {
    try {
      return (instagram ? /(^|\.)instagram\.com$/i : /(^|\.)tiktok\.com$/i).test(new URL(u).hostname);
    } catch {
      return false;
    }
  };
  let url = /^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`;
  for (let i = 0; i < 4; i++) {
    try {
      const res = await fetch(url, {
        method: "GET",
        redirect: "manual",
        headers: { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", Accept: "text/html" },
        signal: AbortSignal.timeout(6000),
        cache: "no-store",
      });
      const next = res.headers.get("location");
      if (!next || res.status < 300 || res.status >= 400) break;
      const to = new URL(next, url).toString();
      if (!sameNet(to)) break;
      url = to;
      if (!isShort(url)) break;
    } catch {
      break;
    }
  }
  // Sin parámetros de seguimiento (?_r=1&_t=…): la dirección del vídeo es la ruta.
  try {
    const u = new URL(url);
    return isShort(url) ? raw : `${u.origin}${u.pathname}`;
  } catch {
    return raw;
  }
}

/**
 * Sound de una campaña al guardarla (A13 de la auditoría de Joan, 06/12/2026): el enlace corto de «Compartir» de
 * TikTok (vm.tiktok.com/…) se guarda ya abierto (tiktok.com/music/…-ID), para no depender de que TikTok responda al
 * pintar el informe. Si no se puede abrir, se guarda tal cual (el informe lo vuelve a intentar). Vacío, vacío.
 */
export async function resolveSoundUrl<T extends string | null | undefined>(raw: T): Promise<T | string> {
  if (!raw || !isShortTikTok(raw)) return raw;
  return expandShortVideoUrl(raw);
}

/** Lo mismo con los sonidos propios de cada formato (format_briefs). `post`: alguno abre una publicación, no un sonido. */
export async function resolveFormatSounds<T extends { sound_url?: string }>(briefs: Partial<Record<string, T>>, isPost: (url: string) => boolean): Promise<{ briefs: Partial<Record<string, T>>; post: boolean }> {
  const entries = await Promise.all(Object.entries(briefs).map(async ([f, b]) => [f, b?.sound_url ? { ...b, sound_url: await resolveSoundUrl(b.sound_url) } : b] as const));
  return { briefs: Object.fromEntries(entries) as Partial<Record<string, T>>, post: entries.some(([, b]) => !!b?.sound_url && isPost(b.sound_url)) };
}
