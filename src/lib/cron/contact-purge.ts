import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Purga de los mensajes del formulario de contacto con más de 12 meses, como promete la política de privacidad
 * (legal-defaults.ts, «Mensajes del formulario de contacto: 12 meses»; auditoría 01/12/2026). Primero las respuestas
 * del equipo con más de 12 meses y después los mensajes (que se llevan en cascada las respuestas que les queden).
 * Solo se devuelve cuántas filas se han borrado, nunca su contenido.
 */
export async function purgeOldContactMessages(months = 12) {
  const admin = createAdminClient();
  const cutoff = new Date();
  cutoff.setUTCMonth(cutoff.getUTCMonth() - months);
  const iso = cutoff.toISOString();
  const { count: replies, error: e1 } = await admin.from("contact_replies").delete({ count: "exact" }).lt("created_at", iso);
  if (e1) throw new Error(`contact_replies: ${e1.message}`);
  const { count: messages, error: e2 } = await admin.from("contact_messages").delete({ count: "exact" }).lt("created_at", iso);
  if (e2) throw new Error(`contact_messages: ${e2.message}`);
  return { contact_messages_deleted: messages ?? 0, contact_replies_deleted: replies ?? 0 };
}
