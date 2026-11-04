/**
 * Lógica pura del editor de la web (Admin → Web), sin "server-only" para poder probarla con vitest (#365):
 * archivos referenciados en config, firma real de las subidas y versión de una sección para los guardados
 * concurrentes (#364). Las acciones de servidor están en src/app/app/admin/web/_shared/actions.ts.
 */
import { isMediaPath, mediaPathFromUrl } from "@/lib/site-content";

/** Todas las rutas de archivos del bucket media que aparecen en un valor de config. */
export function collectMedia(v: unknown, out: Set<string> = new Set()): Set<string> {
  if (typeof v === "string") {
    const p = mediaPathFromUrl(v);
    if (p) out.add(p);
  } else if (Array.isArray(v)) v.forEach((x) => collectMedia(x, out));
  else if (v && typeof v === "object") Object.values(v).forEach((x) => collectMedia(x, out));
  return out;
}

/**
 * De los archivos candidatos, los que se pueden borrar: no aparecen en ningún valor de config (publicado o borrador)
 * y están en una carpeta del editor.
 */
export function unreferencedMedia(candidates: Iterable<string>, configValues: unknown[]): string[] {
  const used = new Set<string>();
  for (const v of configValues) collectMedia(v, used);
  return [...candidates].filter((p) => !used.has(p) && isMediaPath(p));
}

export type UploadKind = "image" | "icon" | "video";

/** ¿Los primeros bytes del archivo corresponden al tipo esperado? (png/jpg/webp, png/ico, mp4). */
export function matchesSignature(kind: UploadKind, b: Uint8Array): boolean {
  const at = (i: number, bytes: number[]) => bytes.every((x, j) => b[i + j] === x);
  const ascii = (i: number, s: string) => at(i, [...s].map((c) => c.charCodeAt(0)));
  if (kind === "video") return ascii(4, "ftyp");
  const png = at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (kind === "icon") return png || at(0, [0x00, 0x00, 0x01, 0x00]);
  return png || at(0, [0xff, 0xd8, 0xff]) || (ascii(0, "RIFF") && ascii(8, "WEBP"));
}

/**
 * Versión de una sección tal y como la abrió el editor: la fecha de lo publicado y la del borrador (o "-" si no hay).
 * Si al guardar no coincide con la de la base de datos, otra persona (u otra pestaña) la ha cambiado (#364).
 */
export function sectionVersion(publishedAt: string | null | undefined, draftAt: string | null | undefined): string {
  const norm = (t: string | null | undefined) => (t ? new Date(t).toISOString() : "-");
  return `${norm(publishedAt)}|${norm(draftAt)}`;
}

export const CONFLICT_MSG = "Otra persona (u otra pestaña) ha cambiado esta sección mientras la editabas. Recarga la página para ver su versión; copia antes lo que quieras conservar de la tuya.";
