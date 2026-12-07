"use server";
import { requireSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { mediaPrefix } from "@/lib/site-content";
import { permissionError } from "@/lib/admin-permissions";
import { orgGuard } from "@/lib/orgs";
import { hitLimit } from "@/lib/rate-limit";
import { reportError } from "@/lib/db";
import { CAMPAIGN_COVER_MAX_MB, CAMPAIGN_COVER_TYPES, isCampaignCoverPath, isFreshCoverPath } from "@/lib/campaign-cover";

/**
 * Portada de campaña subida desde el formulario (artista o admin) al bucket público `media`, carpeta `campaigns/`.
 * Igual que el editor de la web: el servidor autoriza y da una URL firmada de un solo uso, el navegador sube y el
 * servidor comprueba la cabecera y el tamaño real del archivo. La URL pública se guarda en campaigns.cover_url.
 */

/** Subidas de portada por persona y día (auditoría 01/12/2026): el bucket es público y no hay que dejar llenarlo. */
const COVERS_PER_DAY = { max: 30, window: 24 * 3600 };

/**
 * Quién puede subir (auditoría 01/12/2026): un admin con «Gestionar campañas…» o una persona de la organización de la
 * campaña con el permiso de campañas (orgGuard con "campaigns"), no cualquier miembro activo de cualquier organización.
 */
async function denied(orgId: string | undefined): Promise<{ error: string } | { userId: string }> {
  const s = await requireSession();
  if (s.viewingAs) return { error: "Estás viendo el panel de otra persona: solo lectura." };
  if (s.profile.status === "suspended") return { error: "Tu cuenta está suspendida." };
  if (s.profile.role === "admin") {
    const no = permissionError(s.profile, "platform.manage");
    return no ? { error: no } : { userId: s.userId };
  }
  if (s.profile.role !== "artist") return { error: "Solo los artistas y Ritmya suben portadas." };
  if (!orgId || !/^[0-9a-f-]{36}$/i.test(orgId)) return { error: "No sabemos de qué organización es la campaña. Recarga la página." };
  const g = await orgGuard({ orgId }, "campaigns");
  return g.ok ? { userId: s.userId } : { error: g.error };
}

export async function prepareCampaignCover(input: { name: string; size: number; type: string; orgId?: string }): Promise<{ ok: true; path: string; token: string; publicUrl: string } | { ok: false; error: string }> {
  const who = await denied(input?.orgId);
  if ("error" in who) return { ok: false, error: who.error };
  const ext = CAMPAIGN_COVER_TYPES[input?.type as keyof typeof CAMPAIGN_COVER_TYPES];
  if (!ext) return { ok: false, error: "Sube una imagen jpg, png, webp o gif." };
  if (!Number.isFinite(input.size) || input.size <= 0 || input.size > CAMPAIGN_COVER_MAX_MB * 1024 * 1024) return { ok: false, error: `La imagen puede pesar como máximo ${CAMPAIGN_COVER_MAX_MB} MB.` };
  if (!(await hitLimit(`cover:user:${who.userId}`, COVERS_PER_DAY))) return { ok: false, error: `Has llegado al máximo de ${COVERS_PER_DAY.max} portadas subidas hoy. Inténtalo mañana o escríbenos.` };
  const base = String(input.name ?? "").toLowerCase().replace(/\.[a-z0-9]+$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "portada";
  const stamp = new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);
  const path = `campaigns/${stamp}-${crypto.randomUUID().slice(0, 8)}-${base}.${ext}`;
  const { data, error } = await createAdminClient().storage.from("media").createSignedUploadUrl(path);
  if (error || !data) return { ok: false, error: `No se pudo preparar la subida: ${error?.message ?? "error"}` };
  return { ok: true, path, token: data.token, publicUrl: `${mediaPrefix()}${path}` };
}

/**
 * Tamaño real del objeto subido según Storage (auditoría 01/12/2026): la URL firmada no limita lo que se sube, así que
 * el tamaño que dijo el navegador al preparar no vale. null = no se ha podido leer.
 */
async function storedSize(path: string): Promise<number | null> {
  const name = path.slice("campaigns/".length);
  const { data, error } = await createAdminClient().storage.from("media").list("campaigns", { search: name, limit: 5 });
  if (error) {
    reportError("portada: leer tamaño", error, { path });
    return null;
  }
  const size = (data?.find((o) => o.name === name)?.metadata as { size?: number } | undefined)?.size;
  return typeof size === "number" ? size : null;
}

/** Comprueba que lo subido es una imagen de verdad (cabecera del archivo) y no pasa del tamaño máximo; si no, lo borra. */
export async function confirmCampaignCover(path: string, orgId?: string): Promise<{ ok: boolean; error?: string }> {
  const who = await denied(orgId);
  if ("error" in who) return { ok: false, error: who.error };
  // Solo una subida recién preparada, y nunca se borra por un fallo pasajero al leerla (auditoría post-Joan): con la ruta
  // de una portada en uso de otra campaña y un corte al leerla, se borraba.
  if (!isCampaignCoverPath(path) || !isFreshCoverPath(path)) return { ok: false, error: "Ruta no permitida." };
  const size = await storedSize(path);
  if (size == null) return { ok: false, error: "No hemos podido comprobar la imagen. Vuelve a subirla." };
  if (size <= 0 || size > CAMPAIGN_COVER_MAX_MB * 1024 * 1024) {
    await createAdminClient().storage.from("media").remove([path]);
    return { ok: false, error: `La imagen puede pesar como máximo ${CAMPAIGN_COVER_MAX_MB} MB.` };
  }
  let ok = false;
  try {
    const res = await fetch(`${mediaPrefix()}${path}`, { headers: { Range: "bytes=0-31" }, cache: "no-store" });
    if (!res.ok) return { ok: false, error: "No hemos podido comprobar la imagen. Vuelve a subirla." };
    const b = new Uint8Array(await res.arrayBuffer()).slice(0, 32);
    const at = (i: number, bytes: number[]) => bytes.every((x, j) => b[i + j] === x);
    const ascii = (i: number, s: string) => at(i, [...s].map((c) => c.charCodeAt(0)));
    ok = res.ok && (at(0, [0x89, 0x50, 0x4e, 0x47]) || at(0, [0xff, 0xd8, 0xff]) || (ascii(0, "RIFF") && ascii(8, "WEBP")) || ascii(0, "GIF8"));
  } catch (e) {
    console.error("[portada] no se pudo comprobar la subida:", e);
    return { ok: false, error: "No hemos podido comprobar la imagen. Vuelve a subirla." };
  }
  if (!ok) {
    await createAdminClient().storage.from("media").remove([path]);
    return { ok: false, error: "El archivo no es una imagen válida." };
  }
  return { ok: true };
}
