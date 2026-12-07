import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";
import { uploadFolder } from "@/lib/creator/server";
import { tiktokAvatarUrl } from "@/lib/scraping/chartex-parse";

/**
 * Foto de perfil automática desde TikTok (19/11/2026). Chartex da la foto de la cuenta (username_avatar_url), pero es un
 * enlace firmado del CDN de TikTok que caduca en días: se descarga y se guarda en media/avatars/<uid>/tiktok-<fecha>.<ext>,
 * la misma carpeta que las fotos que sube el creador.
 *
 * - Solo si no tiene foto o si la que tiene es una importada antes de TikTok (se refresca): nunca sustituye una que haya
 *   subido él. Si después sube la suya, Mi cuenta borra las demás de la carpeta (saveCreatorProfile).
 * - Solo imágenes jpg/png/webp de 5 MB como mucho y de los dominios de TikTok (tiktokAvatarUrl).
 * - Nunca lanza: si algo falla se registra y el creador se queda como estaba.
 */
export const TIKTOK_AVATAR_PREFIX = "tiktok-";
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Ruta en el bucket media de una URL pública de avatar del creador (solo si es de su carpeta). */
export function avatarPathOf(url: string | null | undefined, userId: string): string | null {
  const m = url?.match(/\/storage\/v1\/object\/public\/media\/(avatars\/[^?#]+)/);
  if (!m) return null;
  const path = decodeURIComponent(m[1]);
  return path.startsWith(uploadFolder("avatar", userId)) ? path : null;
}

/** ¿Es una foto importada de TikTok (y no una subida por el creador)? */
export const isImportedAvatar = (path: string | null) => !!path && (path.split("/").pop() ?? "").startsWith(TIKTOK_AVATAR_PREFIX);

export type AvatarImport = "imported" | "kept_own" | "skipped" | "failed";

export async function importTikTokAvatar(creatorId: string, sourceUrl: string | null | undefined): Promise<AvatarImport> {
  const src = tiktokAvatarUrl(sourceUrl);
  if (!src) return "skipped";
  const admin = createAdminClient();
  try {
    const { data: c, error: readError } = await admin.from("creators").select("avatar_url").eq("user_id", creatorId).maybeSingle();
    if (readError || !c) throw readError ?? new Error("Creador no encontrado");
    const currentPath = avatarPathOf(c.avatar_url, creatorId);
    // Una foto que no es de TikTok (subida por él o de fuera de su carpeta) se respeta siempre.
    if (c.avatar_url && !isImportedAvatar(currentPath)) return "kept_own";

    const res = await fetch(src, { signal: AbortSignal.timeout(10_000), cache: "no-store" });
    // Tras las redirecciones, tiene que seguir siendo el CDN de TikTok.
    if (!res.ok || !tiktokAvatarUrl(res.url || src)) throw new Error(`descarga ${res.status}`);
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    const ext = TYPES[type];
    if (!ext) throw new Error(`tipo no admitido: ${type || "sin tipo"}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) throw new Error(`tamaño no admitido: ${bytes.byteLength}`);

    const folder = uploadFolder("avatar", creatorId).replace(/\/$/, "");
    const path = `${folder}/${TIKTOK_AVATAR_PREFIX}${Date.now()}.${ext}`;
    const { error: upError } = await admin.storage.from("media").upload(path, bytes, { contentType: type, cacheControl: "31536000", upsert: false });
    if (upError) throw upError;
    const publicUrl = admin.storage.from("media").getPublicUrl(path).data.publicUrl;

    // Solo si la foto no ha cambiado mientras tanto (p. ej. el creador ha subido la suya justo ahora).
    let q = admin.from("creators").update({ avatar_url: publicUrl }).eq("user_id", creatorId);
    q = c.avatar_url ? q.eq("avatar_url", c.avatar_url) : q.is("avatar_url", null);
    const { data: updated, error: updError } = await q.select("user_id");
    if (updError || !updated?.length) {
      await admin.storage.from("media").remove([path]);
      if (updError) throw updError;
      return "kept_own";
    }
    // Las importadas anteriores ya no se usan.
    const { data: files } = await admin.storage.from("media").list(folder, { limit: 100 });
    const stale = (files ?? []).map((f) => `${folder}/${f.name}`).filter((f) => f !== path && isImportedAvatar(f));
    if (stale.length) await admin.storage.from("media").remove(stale);
    return "imported";
  } catch (e) {
    reportError("importTikTokAvatar", e, { creatorId });
    return "failed";
  }
}
