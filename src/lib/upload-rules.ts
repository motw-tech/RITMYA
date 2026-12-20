/**
 * Reglas puras de las subidas a Storage (sin dependencias del navegador, para poder probarlas con Vitest).
 * Las políticas de Storage exigen la extensión al final del nombre (\.(mp4|mov|webm)$, \.(pdf|jpe?g|png)$), así que
 * al recortar el nombre se recorta solo la base y se conserva la extensión (en minúscula).
 */

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** Nombre seguro para Storage: base en minúsculas sin acentos (máx. 60 caracteres) + extensión original en minúscula. */
export function safeFileName(name: string): string {
  const n = (name || "").trim();
  const dot = n.lastIndexOf(".");
  const ext = dot > 0 ? n.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 10) : "";
  const base = slug(dot > 0 ? n.slice(0, dot) : n).slice(0, 60).replace(/-+$/, "") || "archivo";
  return ext ? `${base}.${ext}` : base;
}

export function storagePath(prefix: string, name: string, now = new Date()) {
  const stamp = now.toISOString().replace(/[^0-9]/g, "").slice(0, 14);
  const rand = (globalThis.crypto?.randomUUID?.() ?? String(Date.now())).slice(0, 8);
  return `${prefix}/${stamp}-${rand}-${safeFileName(name)}`;
}

/**
 * Cuota del bucket privado por creador y carpeta. Tiene que coincidir con la política «privado: own write»
 * (migración 20261105110500_archivos_escala.sql).
 */
export const PRIVATE_QUOTAS: Record<string, { files: number; bytes: number; text: string }> = {
  videos: { files: 300, bytes: 3 * 1024 ** 3, text: "300 vídeos o 3 GB" },
  stats: { files: 100, bytes: 3 * 1024 ** 3, text: "100 grabaciones o 3 GB" },
  facturas: { files: 500, bytes: 1024 ** 3, text: "500 facturas o 1 GB" },
};

/** Carpeta del bucket privado de un prefijo `<user_id>/<carpeta>` (null si no es una carpeta de creador). */
export function privateFolder(prefix: string): string | null {
  const [owner, folder] = prefix.split("/");
  return owner && /^[0-9a-f-]{36}$/i.test(owner) && folder && folder in PRIVATE_QUOTAS ? folder : null;
}

/** Extensiones que exige la política de Storage en cada carpeta del bucket privado (lower(name) ~ '\.(…)$'). */
export const PRIVATE_EXTENSIONS: Record<string, string[]> = {
  videos: ["mp4", "mov", "webm"],
  stats: ["mp4", "mov", "webm"],
  facturas: ["pdf", "jpg", "jpeg", "png"],
};

/**
 * Antes de subir: si el nombre no acaba en una extensión que admita la carpeta, Storage lo rechaza con un 403 que
 * parece un problema de permisos (un .m4v, o un PDF sin extensión). Devuelve el mensaje claro, o null si vale.
 */
export function extensionError(prefix: string, name: string): string | null {
  const folder = privateFolder(prefix);
  const allowed = folder ? PRIVATE_EXTENSIONS[folder] : null;
  if (!allowed) return null;
  const ext = safeFileName(name).split(".").slice(1).pop() ?? "";
  if (ext && allowed.includes(ext)) return null;
  const list = allowed.filter((e) => e !== "jpeg").map((e) => `.${e}`);
  const wanted = `${list.slice(0, -1).join(", ")} o ${list[list.length - 1]}`;
  return ext
    ? `Ese archivo es .${ext} y aquí solo se admiten ${wanted}. Expórtalo en uno de esos formatos (o cámbiale la extensión si ya lo es) y vuelve a subirlo.`
    : `El archivo no tiene extensión: ponle ${wanted} al final del nombre (según lo que sea) y vuelve a subirlo.`;
}

export function quotaFull(folder: string, files: number, bytes: number): boolean {
  const q = PRIVATE_QUOTAS[folder];
  return !!q && (files >= q.files || bytes >= q.bytes);
}

export function quotaErrorText(folder: string): string {
  const q = PRIVATE_QUOTAS[folder];
  return `Has llegado al límite de espacio de tu cuenta para esta carpeta (${q?.text ?? "límite de archivos"}). Escríbenos y te ayudamos a liberar espacio.`;
}

/** Mensaje en español para un fallo de subida (sin el texto técnico de Storage, #125). */
export function uploadErrorText(status: number | null, message = ""): string {
  if (status === 413 || /size|too large|exceed/i.test(message)) return "El archivo pesa demasiado.";
  if (status === 415 || /mime|type/i.test(message)) return "Ese tipo de archivo no se admite.";
  if (status === 401 || /jwt|expired|unauthor/i.test(message)) return "Tu sesión ha caducado. Vuelve a entrar y pulsa de nuevo para continuar donde se quedó.";
  if (status === 403 || /security|policy/i.test(message)) return "No se ha podido subir: comprueba el tipo de archivo o recarga la página (puede que tu sesión haya caducado).";
  if (status === 409) return "Ese archivo ya existe. Vuelve a intentarlo.";
  if (status === 0 || /network|fetch/i.test(message)) return "Se ha cortado la conexión. Vuelve a pulsar para continuar donde se quedó.";
  return "No se ha podido subir el archivo. Inténtalo de nuevo.";
}

/** Formato real de un archivo por sus primeros bytes (SEC-06): no basta con la extensión ni con el tipo que declara el navegador. */
export type SniffedFormat = "pdf" | "jpeg" | "png" | "gif" | "webp" | "mp4" | "webm";

export function sniffFormat(b: Uint8Array): SniffedFormat | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b.length >= 5 && ascii(0, 5) === "%PDF-") return "pdf";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length >= 8 && b[0] === 0x89 && ascii(1, 4) === "PNG") return "png";
  if (b.length >= 4 && ascii(0, 4) === "GIF8") return "gif";
  if (b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "webm";
  // MP4 y MOV: cajas ISO (ftyp) o, en MOV antiguos, una de sus cajas habituales al principio.
  if (b.length >= 8 && ["ftyp", "moov", "mdat", "wide", "free", "skip"].includes(ascii(4, 8))) return "mp4";
  return null;
}

/** Formatos reales que admite cada uso de subida. */
export const UPLOAD_FORMATS: Record<"video" | "stats" | "invoice" | "avatar", SniffedFormat[]> = {
  video: ["mp4", "webm"],
  stats: ["mp4", "webm"],
  invoice: ["pdf", "jpeg", "png"],
  avatar: ["jpeg", "png", "webp", "gif"],
};
