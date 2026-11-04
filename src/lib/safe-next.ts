/**
 * Destino tras entrar (`?next=`): solo rutas internas del panel o de las pantallas de acceso que lo necesitan.
 * Evita redirecciones abiertas del tipo `next=@evil.com`, `next=//evil.com`, `next=/\evil.com` o `next=https://evil.com`.
 * Sin dependencias: se usa en el proxy, en el servidor y en el cliente.
 */
const ALLOWED_PREFIXES = ["/app", "/auth/nueva-contrasena", "/auth/mfa"];
const BASE = "http://vz.invalid";

export function safeNext(raw: unknown, fallback = "/app"): string {
  if (typeof raw !== "string") return fallback;
  const v = raw.trim();
  if (!v || v.length > 512) return fallback;
  // Ruta absoluta del propio sitio: "/" y no "//" ni "/\" (los navegadores tratan "\" como "/").
  if (!v.startsWith("/") || v.startsWith("//") || v.startsWith("/\\")) return fallback;
  // Nada de barras invertidas ni caracteres de control (tabuladores y saltos se ignoran al parsear URLs).
  if (/[\\\u0000-\u001f\u007f]/.test(v)) return fallback;
  let url: URL;
  try {
    url = new URL(v, BASE);
  } catch {
    return fallback;
  }
  if (url.origin !== BASE) return fallback;
  const okPrefix = ALLOWED_PREFIXES.some((p) => url.pathname === p || url.pathname.startsWith(`${p}/`));
  if (!okPrefix) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}
