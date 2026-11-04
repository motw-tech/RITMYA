import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";

/**
 * Lo que le toca hacer al creador (#332), igual que «Te toca» del artista: contraofertas por responder, vídeos con
 * cambios pedidos y borradores aprobados sin publicar o con el enlace rechazado. Los contadores del menú usan
 * consultas `head: true` (sin descargar filas), como orgPendingCounts.
 */

export type CreatorTodoKind = "counter" | "changes" | "publish" | "failed";

export interface CreatorTodoItem {
  id: string;
  kind: CreatorTodoKind;
  campaignId: string;
  campaignName: string;
  /** Importe de la contraoferta (solo «counter»). */
  cents: number | null;
  /** Plazo para publicar (solo «publish» y «failed»). */
  deadline: string | null;
  /** Desde cuándo está pendiente. */
  since: string | null;
}

/** Contadores del menú: «Campañas» (contraofertas) y «Mis vídeos» (cambios pedidos y publicaciones pendientes). */
export async function creatorPendingCounts(userId: string): Promise<{ campaigns: number; videos: number }> {
  const admin = createAdminClient();
  const [{ count: counters, error: e1 }, { count: changes, error: e2 }, { count: publish, error: e3 }] = await Promise.all([
    admin.from("campaign_applications").select("id", { count: "exact", head: true }).eq("creator_id", userId).eq("status", "countered"),
    admin.from("campaign_videos").select("id", { count: "exact", head: true }).eq("creator_id", userId).eq("status", "changes_requested"),
    admin.from("campaign_videos").select("id", { count: "exact", head: true }).eq("creator_id", userId).eq("status", "approved").in("publication_status", ["pending", "failed"]),
  ]);
  for (const e of [e1, e2, e3]) if (e) reportError("creatorPendingCounts", e, { userId });
  return { campaigns: counters ?? 0, videos: (changes ?? 0) + (publish ?? 0) };
}

/** Lista de pendientes para el Inicio, lo más urgente primero (publicaciones con plazo y enlaces rechazados). */
export async function creatorTodo(userId: string): Promise<CreatorTodoItem[]> {
  const admin = createAdminClient();
  const [{ data: apps, error: e1 }, { data: vids, error: e2 }] = await Promise.all([
    admin.from("campaign_applications").select("id, campaign_id, counter_cents, decided_at").eq("creator_id", userId).eq("status", "countered").order("decided_at").limit(50),
    admin
      .from("campaign_videos")
      .select("id, campaign_id, status, publication_status, publish_deadline_at, decided_at")
      .eq("creator_id", userId)
      .or("status.eq.changes_requested,and(status.eq.approved,publication_status.in.(pending,failed))")
      .order("decided_at")
      .limit(50),
  ]);
  if (e1) reportError("creatorTodo: contraofertas", e1, { userId });
  if (e2) reportError("creatorTodo: vídeos", e2, { userId });
  const ids = [...new Set([...(apps ?? []).map((a) => a.campaign_id), ...(vids ?? []).map((v) => v.campaign_id)])];
  const { data: camps } = ids.length ? await admin.from("campaigns").select("id, name").in("id", ids) : { data: [] as { id: string; name: string }[] };
  const name = (id: string) => camps?.find((c) => c.id === id)?.name ?? "Campaña";
  const items: CreatorTodoItem[] = [
    ...(vids ?? [])
      .filter((v) => v.status === "approved")
      .map((v) => ({ id: v.id, kind: (v.publication_status === "failed" ? "failed" : "publish") as CreatorTodoKind, campaignId: v.campaign_id, campaignName: name(v.campaign_id), cents: null, deadline: v.publish_deadline_at, since: v.decided_at }))
      .sort((a, b) => (a.deadline ?? "9").localeCompare(b.deadline ?? "9")),
    ...(apps ?? []).map((a) => ({ id: a.id, kind: "counter" as const, campaignId: a.campaign_id, campaignName: name(a.campaign_id), cents: a.counter_cents, deadline: null, since: a.decided_at })),
    ...(vids ?? [])
      .filter((v) => v.status === "changes_requested")
      .map((v) => ({ id: v.id, kind: "changes" as const, campaignId: v.campaign_id, campaignName: name(v.campaign_id), cents: null, deadline: null, since: v.decided_at })),
  ];
  return items;
}
