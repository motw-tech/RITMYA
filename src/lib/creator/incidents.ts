import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { incidentStatus, incidentTopic, type Incident } from "@/lib/incidents";

/**
 * Incidencias del creador con las respuestas de Ritmya (C14 de la auditoría de Joan): las últimas 30, de la más nueva
 * a la más antigua. Las respuestas se leen aquí (con la clave de servicio) y solo su texto y fecha: contact_replies
 * guarda también quién respondió y los errores de correo, que no son para el creador.
 */
export async function getMyIncidents(userId: string): Promise<Incident[]> {
  const admin = createAdminClient();
  const { data: msgs, error } = await admin
    .from("contact_messages")
    .select("id, kind, message, status, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) throw new Error("No se han podido leer tus incidencias.");
  if (!msgs?.length) return [];
  const { data: replies, error: e2 } = await admin
    .from("contact_replies")
    .select("message_id, body, created_at")
    .in("message_id", msgs.map((m) => m.id))
    .order("created_at");
  if (e2) throw new Error("No se han podido leer las respuestas a tus incidencias.");
  return msgs.map((m) => ({
    id: m.id,
    topic: incidentTopic(m.kind),
    message: m.message,
    status: incidentStatus(m.status),
    created_at: m.created_at,
    replies: (replies ?? []).filter((r) => r.message_id === m.id).map((r) => ({ body: r.body, created_at: r.created_at })),
  }));
}
