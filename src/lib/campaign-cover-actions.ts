"use server";
import { requireSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { mediaPrefix } from "@/lib/site-content";
import { permissionError } from "@/lib/admin-permissions";
import { CAMPAIGN_COVER_MAX_MB, CAMPAIGN_COVER_TYPES, isCampaignCoverPath } from "@/lib/campaign-cover";

/**
 * Portada de campaña subida desde el formulario (artista o admin) al bucket público `media`, carpeta `campaigns/`.
 * Igual que el editor de la web: el servidor autoriza y da una URL firmada de un solo uso, el navegador sube y el
 * servidor comprueba la cabecera real del archivo. La URL pública se guarda en campaigns.cover_url.
 */
async function denied(): Promise<string | null> {
  const s = await requireSession();
  if (s.viewingAs) return "Estás viendo el panel de otra persona: solo lectura.";
  if (s.profile.status === "suspended") return "Tu cuenta está suspendida.";
  if (s.profile.role === "admin") return permissionError(s.profile, "platform.manage");
  if (s.profile.role !== "artist") return "Solo los artistas y Ritmya suben portadas.";
  const { data, error } = await createAdminClient().from("organization_members").select("org_id").eq("user_id", s.userId).eq("status", "active").limit(1);
  if (error) return "No se ha podido comprobar tu organización.";
  return data?.length ? null : "No perteneces a ninguna organización.";
}

export async function prepareCampaignCover(input: { name: string; size: number; type: string }): Promise<{ ok: true; path: string; token: string; publicUrl: string } | { ok: false; error: string }> {
  const no = await denied();
  if (no) return { ok: false, error: no };
  const ext = CAMPAIGN_COVER_TYPES[input?.type as keyof typeof CAMPAIGN_COVER_TYPES];
  if (!ext) return { ok: false, error: "Sube una imagen jpg, png, webp o gif." };
  if (!Number.isFinite(input.size) || input.size <= 0 || input.size > CAMPAIGN_COVER_MAX_MB * 1024 * 1024) return { ok: false, error: `La imagen puede pesar como máximo ${CAMPAIGN_COVER_MAX_MB} MB.` };
  const base = String(input.name ?? "").toLowerCase().replace(/\.[a-z0-9]+$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "portada";
  const stamp = new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);
  const path = `campaigns/${stamp}-${crypto.randomUUID().slice(0, 8)}-${base}.${ext}`;
  const { data, error } = await createAdminClient().storage.from("media").createSignedUploadUrl(path);
  if (error || !data) return { ok: false, error: `No se pudo preparar la subida: ${error?.message ?? "error"}` };
  return { ok: true, path, token: data.token, publicUrl: `${mediaPrefix()}${path}` };
}

/** Comprueba que lo subido es una imagen de verdad (cabecera del archivo); si no, lo borra. */
export async function confirmCampaignCover(path: string): Promise<{ ok: boolean; error?: string }> {
  const no = await denied();
  if (no) return { ok: false, error: no };
  if (!isCampaignCoverPath(path)) return { ok: false, error: "Ruta no permitida." };
  let ok = false;
  try {
    const res = await fetch(`${mediaPrefix()}${path}`, { headers: { Range: "bytes=0-31" }, cache: "no-store" });
    const b = new Uint8Array(await res.arrayBuffer()).slice(0, 32);
    const at = (i: number, bytes: number[]) => bytes.every((x, j) => b[i + j] === x);
    const ascii = (i: number, s: string) => at(i, [...s].map((c) => c.charCodeAt(0)));
    ok = res.ok && (at(0, [0x89, 0x50, 0x4e, 0x47]) || at(0, [0xff, 0xd8, 0xff]) || (ascii(0, "RIFF") && ascii(8, "WEBP")) || ascii(0, "GIF8"));
  } catch (e) {
    console.error("[portada] no se pudo comprobar la subida:", e);
  }
  if (!ok) {
    await createAdminClient().storage.from("media").remove([path]);
    return { ok: false, error: "El archivo no es una imagen válida." };
  }
  return { ok: true };
}
