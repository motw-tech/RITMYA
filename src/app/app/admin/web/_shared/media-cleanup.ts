import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { unreferencedMedia } from "@/lib/web-editor";

/**
 * Borra del bucket los archivos candidatos que ya no aparecen en ninguna clave de config (publicada o borrador).
 * La usan el editor de la web y Admin → Registro y acceso (#360), siempre DESPUÉS de guardar. No es una acción de
 * servidor (no se puede llamar desde el navegador).
 */
export async function deleteUnreferenced(candidates: Set<string>) {
  if (!candidates.size) return;
  const admin = createAdminClient();
  const { data, error } = await admin.from("config").select("value");
  if (error) return console.error("[web] no se pudo comprobar qué archivos siguen en uso:", error.message);
  const remove = unreferencedMedia(candidates, (data ?? []).map((r) => r.value));
  if (!remove.length) return;
  const { error: delError } = await admin.storage.from("media").remove(remove);
  if (delError) console.error("[web] no se pudieron borrar archivos sin uso:", delError.message);
}
