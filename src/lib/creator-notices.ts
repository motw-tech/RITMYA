import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";
import { siteUrl } from "@/lib/env";
import { pushToUsers } from "@/lib/push/send";

/** Cuántos avisos se enseñan en Avisos (los más recientes). */
export const CREATOR_NOTICES_LIMIT = 100;

/**
 * Guarda un aviso en el panel del creador (creator_notifications, 19/11/2026): lo mismo que le llega por email, para
 * que lo vea dentro de la app mientras no hay notificaciones push. Nunca lanza: un aviso que no se guarda no debe
 * romper la acción que lo origina (queda en el registro de errores).
 */
export async function addCreatorNotice(creatorId: string, n: { title: string; body?: string | null; href?: string | null; kind?: string }): Promise<void> {
  // Enlaces del propio sitio, relativos: así funcionan igual en la web y en la app.
  const href = n.href && n.href.startsWith(siteUrl()) ? n.href.slice(siteUrl().length) || "/" : (n.href ?? null);
  const { error } = await createAdminClient()
    .from("creator_notifications")
    .insert({ creator_id: creatorId, kind: n.kind ?? "info", title: n.title.slice(0, 200), body: n.body ? n.body.slice(0, 2000) : null, href });
  if (error) reportError("addCreatorNotice", error, { creatorId });
}

/**
 * Push de un aviso al creador que no tiene email (los demás lo reciben junto al correo: mailPush en src/lib/email.ts).
 * Nunca lanza.
 */
export async function pushCreatorNotice(creatorId: string, n: { title: string; body?: string | null; href?: string | null }): Promise<void> {
  const href = n.href && n.href.startsWith(siteUrl()) ? n.href.slice(siteUrl().length) || "/" : (n.href ?? null);
  await pushToUsers([creatorId], { title: n.title, body: n.body ?? null, href: href && href.startsWith("/") ? href : "/app/creador/avisos" });
}

/** Avisos sin leer de un creador (contador del menú). 0 si no se puede leer: el contador no debe romper el panel. */
export async function unreadCreatorNotices(creatorId: string): Promise<number> {
  const { count, error } = await createAdminClient().from("creator_notifications").select("id", { count: "exact", head: true }).eq("creator_id", creatorId).is("read_at", null);
  if (error) {
    reportError("unreadCreatorNotices", error, { creatorId });
    return 0;
  }
  return count ?? 0;
}
