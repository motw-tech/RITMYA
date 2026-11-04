"use server";
import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { permissionError } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { CONFIG_TAG, DRAFT_PREFIX } from "@/lib/config";
import { describeIssues, isMediaPath, MEDIA_FOLDERS, mediaPathFromUrl, mediaPrefix, type ThemeContent } from "@/lib/site-content";
import { themeContrastChecks } from "@/lib/theme";
import { normalize, SECTIONS, sectionKeySchema, type SectionKey } from "./sections";

export interface SaveResult {
  ok: boolean;
  error?: string;
  /** Errores por campo, ya en español y con la ubicación ("Tarjeta 3 · Nombre: …"). */
  issues?: string[];
  /** El guardado necesita confirmación explícita (p. ej. contraste bajo en el tema). */
  needsConfirm?: boolean;
}

const modeSchema = z.enum(["draft", "publish"]);

/** Todas las rutas de archivos del bucket media que aparecen en un valor de config. */
function collectMedia(v: unknown, out: Set<string> = new Set()): Set<string> {
  if (typeof v === "string") {
    const p = mediaPathFromUrl(v);
    if (p) out.add(p);
  } else if (Array.isArray(v)) v.forEach((x) => collectMedia(x, out));
  else if (v && typeof v === "object") Object.values(v).forEach((x) => collectMedia(x, out));
  return out;
}

/** Borra del bucket los archivos candidatos que ya no aparecen en ninguna clave de config (publicada o borrador). */
async function deleteUnreferenced(candidates: Set<string>) {
  if (!candidates.size) return;
  const admin = createAdminClient();
  const { data, error } = await admin.from("config").select("value");
  if (error) return console.error("[web] no se pudo comprobar qué archivos siguen en uso:", error.message);
  const used = new Set<string>();
  for (const r of data ?? []) collectMedia(r.value, used);
  const remove = [...candidates].filter((p) => !used.has(p) && isMediaPath(p));
  if (!remove.length) return;
  const { error: delError } = await admin.storage.from("media").remove(remove);
  if (delError) console.error("[web] no se pudieron borrar archivos sin uso:", delError.message);
}

async function log(actor: string, action: string, key: string, details: unknown) {
  const { error } = await createAdminClient().from("activity_log").insert({ actor_id: actor, action, object_type: "config", object_id: key, details: details as never });
  if (error) console.error("[web] no se pudo registrar en activity_log:", error.message);
}

function refresh() {
  updateTag(CONFIG_TAG);
  revalidatePath("/", "layout");
}

/**
 * Guarda una sección del editor. `draft` la deja como borrador (visible solo en la vista previa del admin);
 * `publish` la publica y elimina el borrador. Los archivos que dejan de usarse se borran después de guardar,
 * nunca antes: si algo falla, la web publicada sigue intacta.
 */
export async function saveSection(key: SectionKey, input: unknown, mode: "draft" | "publish", opts?: { confirmLowContrast?: boolean }): Promise<SaveResult> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "config.edit");
  if (denied) return { ok: false, error: denied };
  const k = sectionKeySchema.safeParse(key);
  const m = modeSchema.safeParse(mode);
  if (!k.success || !m.success) return { ok: false, error: "Sección no permitida" };
  const def = SECTIONS[k.data];
  const parsed = def.schema.safeParse(input);
  if (!parsed.success) {
    const issues = describeIssues(parsed.error);
    return { ok: false, error: issues.length > 1 ? "Revisa estos campos:" : (issues[0] ?? "Revisa los campos"), issues: issues.length > 1 ? issues : undefined };
  }
  if (k.data === "public.theme" && !opts?.confirmLowContrast) {
    const low = themeContrastChecks(parsed.data as ThemeContent).filter((c) => c.ratio < c.min);
    if (low.length) {
      return {
        ok: false,
        needsConfirm: true,
        error: `Contraste por debajo de lo recomendado (WCAG AA): ${low.map((c) => `${c.label} ${c.ratio.toFixed(1)}:1`).join("; ")}. ¿Guardar igualmente?`,
      };
    }
  }
  const value = normalize(k.data, parsed.data, m.data);
  const admin = createAdminClient();
  const draftKey = `${DRAFT_PREFIX}${k.data}`;
  const { data: before } = await admin.from("config").select("key, value").in("key", [k.data, draftKey]);
  const now = new Date().toISOString();

  if (m.data === "draft") {
    const { error } = await admin.from("config").upsert({ key: draftKey, value: value as never, description: `Borrador: ${def.label}`, updated_at: now });
    if (error) return { ok: false, error: `No se pudo guardar el borrador: ${error.message}` };
    await log(s.userId, "config.draft", k.data, value);
  } else {
    const { error } = await admin.from("config").upsert({ key: k.data, value: value as never, description: def.label, updated_at: now });
    if (error) return { ok: false, error: `No se pudo publicar: ${error.message}` };
    const { error: delError } = await admin.from("config").delete().eq("key", draftKey);
    if (delError) console.error("[web] no se pudo borrar el borrador:", delError.message);
    await log(s.userId, "config.update", k.data, value);
  }

  // Archivos que estaban en la versión anterior (publicada o borrador) y ya no se usan en ningún sitio.
  const candidates = new Set<string>();
  for (const r of before ?? []) collectMedia(r.value, candidates);
  await deleteUnreferenced(candidates);
  refresh();
  return { ok: true };
}

/** Descarta el borrador de una sección (lo publicado no cambia). */
export async function discardDraft(key: SectionKey): Promise<SaveResult> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "config.edit");
  if (denied) return { ok: false, error: denied };
  const k = sectionKeySchema.safeParse(key);
  if (!k.success) return { ok: false, error: "Sección no permitida" };
  const admin = createAdminClient();
  const draftKey = `${DRAFT_PREFIX}${k.data}`;
  const { data: before } = await admin.from("config").select("value").eq("key", draftKey).maybeSingle();
  const { error } = await admin.from("config").delete().eq("key", draftKey);
  if (error) return { ok: false, error: error.message };
  await log(s.userId, "config.draft_discard", k.data, null);
  await deleteUnreferenced(collectMedia(before?.value));
  refresh();
  return { ok: true };
}

/** Vuelve a publicar una versión anterior (del historial de activity_log), validándola con el esquema actual. */
export async function restoreVersion(key: SectionKey, logId: number): Promise<SaveResult> {
  const denied = permissionError((await requireRole("admin")).profile, "config.edit");
  if (denied) return { ok: false, error: denied };
  const k = sectionKeySchema.safeParse(key);
  const id = z.number().int().positive().safeParse(logId);
  if (!k.success || !id.success) return { ok: false, error: "Versión no válida" };
  const { data } = await createAdminClient().from("activity_log").select("details, object_id, action").eq("id", id.data).maybeSingle();
  if (!data || data.object_id !== k.data || !["config.update", "config.draft"].includes(data.action)) return { ok: false, error: "No se encuentra esa versión" };
  const r = await saveSection(k.data, data.details, "publish", { confirmLowContrast: true });
  return r.ok ? r : { ...r, error: `Esa versión ya no es válida con las reglas actuales. ${r.error ?? ""}`.trim() };
}

/* ---------- Subidas al bucket media ---------- */

export type UploadKind = "image" | "icon" | "video";

const UPLOAD_RULES: Record<UploadKind, { types: Record<string, string>; maxMb: number }> = {
  image: { types: { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" }, maxMb: 10 },
  icon: { types: { "image/png": "png", "image/x-icon": "ico", "image/vnd.microsoft.icon": "ico" }, maxMb: 1 },
  video: { types: { "video/mp4": "mp4" }, maxMb: 15 },
};

const prepareSchema = z.object({
  folder: z.enum(MEDIA_FOLDERS),
  kind: z.enum(["image", "icon", "video"]),
  name: z.string().max(200),
  size: z.number().int().positive(),
  type: z.string().max(100),
});

/**
 * Autoriza una subida: comprueba rol, carpeta, tipo y tamaño en el servidor y devuelve una URL firmada de un solo uso.
 * El bucket repite los límites (migración 20261104120000) y confirmUpload revisa la firma real del archivo.
 */
export async function prepareUpload(input: z.input<typeof prepareSchema>): Promise<{ ok: true; path: string; token: string; publicUrl: string } | { ok: false; error: string }> {
  const denied = permissionError((await requireRole("admin")).profile, "config.edit");
  if (denied) return { ok: false, error: denied };
  const p = prepareSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "Subida no válida" };
  const rule = UPLOAD_RULES[p.data.kind];
  const ext = rule.types[p.data.type];
  if (!ext) return { ok: false, error: p.data.kind === "video" ? "Sube el vídeo en mp4 (H.264)." : p.data.kind === "icon" ? "El favicon debe ser png o ico." : "Sube una imagen jpg, png o webp." };
  if (p.data.size > rule.maxMb * 1024 * 1024) return { ok: false, error: `Máximo ${rule.maxMb} MB por archivo.` };
  const base = p.data.name.toLowerCase().replace(/\.[a-z0-9]+$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "archivo";
  const stamp = new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);
  const path = `${p.data.folder}/${stamp}-${crypto.randomUUID().slice(0, 8)}-${base}.${ext}`;
  const { data, error } = await createAdminClient().storage.from("media").createSignedUploadUrl(path);
  if (error || !data) return { ok: false, error: `No se pudo preparar la subida: ${error?.message ?? "error"}` };
  return { ok: true, path, token: data.token, publicUrl: `${mediaPrefix()}${path}` };
}

function matchesSignature(kind: UploadKind, b: Uint8Array): boolean {
  const at = (i: number, bytes: number[]) => bytes.every((x, j) => b[i + j] === x);
  const ascii = (i: number, s: string) => at(i, [...s].map((c) => c.charCodeAt(0)));
  if (kind === "video") return ascii(4, "ftyp");
  const png = at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (kind === "icon") return png || at(0, [0x00, 0x00, 0x01, 0x00]);
  return png || at(0, [0xff, 0xd8, 0xff]) || (ascii(0, "RIFF") && ascii(8, "WEBP"));
}

/** Comprueba que lo subido es de verdad del tipo esperado (cabecera del archivo); si no, lo borra. */
export async function confirmUpload(path: string, kind: UploadKind): Promise<{ ok: boolean; error?: string }> {
  const denied = permissionError((await requireRole("admin")).profile, "config.edit");
  if (denied) return { ok: false, error: denied };
  if (!isMediaPath(path) || !["image", "icon", "video"].includes(kind)) return { ok: false, error: "Ruta no permitida" };
  const admin = createAdminClient();
  let ok = false;
  try {
    const res = await fetch(`${mediaPrefix()}${path}`, { headers: { Range: "bytes=0-31" }, cache: "no-store" });
    const buf = new Uint8Array(await res.arrayBuffer()).slice(0, 32);
    ok = res.ok && matchesSignature(kind, buf);
  } catch (e) {
    console.error("[web] no se pudo comprobar la subida:", e);
  }
  if (!ok) {
    await admin.storage.from("media").remove([path]);
    return { ok: false, error: "El archivo no es válido (el contenido no coincide con su tipo)." };
  }
  return { ok: true };
}

/**
 * Limpieza de archivos huérfanos: borra de hero/, auth/, showcase/, steps/, brand/ y stories/ lo que no aparece
 * en ninguna clave de config y tiene más de 24 horas (subidas que nunca se guardaron, versiones antiguas…).
 */
export async function cleanupUnusedMedia(): Promise<{ ok: boolean; removed?: number; error?: string }> {
  const denied = permissionError((await requireRole("admin")).profile, "config.edit");
  if (denied) return { ok: false, error: denied };
  const admin = createAdminClient();
  const { data: rows, error } = await admin.from("config").select("value");
  if (error) return { ok: false, error: error.message };
  const used = new Set<string>();
  for (const r of rows ?? []) collectMedia(r.value, used);
  const cutoff = Date.now() - 24 * 3600 * 1000;
  const remove: string[] = [];
  for (const folder of MEDIA_FOLDERS) {
    for (let offset = 0; ; offset += 1000) {
      const { data: files, error: listError } = await admin.storage.from("media").list(folder, { limit: 1000, offset });
      if (listError) return { ok: false, error: listError.message };
      for (const f of files ?? []) {
        if (!f.id) continue; // subcarpeta
        const path = `${folder}/${f.name}`;
        const created = Date.parse(f.created_at ?? "") || 0;
        if (isMediaPath(path) && !used.has(path) && created < cutoff) remove.push(path);
      }
      if (!files || files.length < 1000) break;
    }
  }
  for (let i = 0; i < remove.length; i += 100) {
    const { error: delError } = await admin.storage.from("media").remove(remove.slice(i, i + 100));
    if (delError) return { ok: false, error: delError.message, removed: i };
  }
  await createAdminClient().from("activity_log").insert({ actor_id: (await requireRole("admin")).userId, action: "media.cleanup", object_type: "storage", object_id: "media", details: { removed: remove.length } as never });
  return { ok: true, removed: remove.length };
}
