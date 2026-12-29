import "server-only";
import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { EVENTS_ENABLED } from "@/lib/events";
import { reportError } from "@/lib/db";
import { availabilityOf } from "@/lib/creator/campaign";
import { reservationLeft, uploadState } from "@/lib/creator/rules";
import { videoDue } from "@/lib/campaign-rules";
import { creatorShareCents } from "@/lib/economics";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { counterDeadline } from "@/lib/campaign-flow-limits";

/**
 * Lo que le toca hacer al creador (#332), igual que «Te toca» del artista: contraofertas por responder, el primer
 * vídeo de las campañas en las que ya está dentro, vídeos con cambios pedidos y borradores aprobados sin publicar o
 * con el enlace rechazado (estos, solo con el perfil aprobado). Los contadores del menú salen de una sola función SQL
 * (creator_pending_counts) con la misma regla. Los cambios pedidos solo cuentan si aún puede subir la nueva versión
 * (D1-4): no en campañas terminadas, cerradas o sin bolsa para su precio.
 */

/**
 * Memorizadas por petición (el menú y el Inicio piden lo mismo a la vez): React cache compara argumentos por
 * identidad, así que la lista de ids va como clave estable (ordenada y unida). availabilityOf recibe filas de
 * campaña (objetos) y no se memoriza.
 */
const idsKey = (ids: string[]) => [...new Set(ids)].sort().join(",");
const fromKey = (key: string) => (key ? key.split(",") : []);

/** Campañas (de entre `campaignIds`) en las que el creador puede subir ahora, con la regla de la ficha y submit_video. */
function uploadableCampaigns(userId: string, campaignIds: string[]): Promise<Set<string>> {
  return uploadableByKey(userId, idsKey(campaignIds));
}

const uploadableByKey = cache(async (userId: string, key: string): Promise<Set<string>> => {
  const campaignIds = fromKey(key);
  const out = new Set<string>();
  if (!campaignIds.length) return out;
  const admin = createAdminClient();
  const [{ data: camps, error: e1 }, { data: apps, error: e2 }, { data: creator, error: e3 }, { data: sent, error: e4 }] = await Promise.all([
    admin.from("campaigns").select("id, status, end_date, budget_cents, max_creators").in("id", campaignIds),
    admin.from("campaign_applications").select("campaign_id, status, agreed_cents, videos_allowed").eq("creator_id", userId).in("campaign_id", campaignIds),
    admin.from("creators").select("review_status").eq("user_id", userId).maybeSingle(),
    // Cada vídeo en revisión o aprobado deja de estar en su reserva (pasó a ser el vídeo).
    admin.from("campaign_videos").select("campaign_id, status").eq("creator_id", userId).in("campaign_id", campaignIds).in("status", ["submitted", "approved"]),
  ]);
  for (const e of [e1, e2, e3, e4]) if (e) reportError("creatorTodo: campañas", e, { userId });
  const avail = await availabilityOf(camps ?? []);
  for (const c of camps ?? []) {
    const a = avail.get(c.id);
    const app = (apps ?? []).find((x) => x.campaign_id === c.id);
    const u = uploadState(c, a?.availability ?? "cerrada", a?.free ?? null, app, creator?.review_status === "approved", reservationLeft(app, (sent ?? []).filter((v) => v.campaign_id === c.id)));
    if (u.canUpload && !u.budgetShort) out.add(c.id);
  }
  return out;
});

/** Campañas (de entre `campaignIds`) que siguen abiertas: solo ahí se puede aceptar o responder una contraoferta. */
function openCampaigns(campaignIds: string[]): Promise<Set<string>> {
  return openByKey(idsKey(campaignIds));
}

const openByKey = cache(async (key: string): Promise<Set<string>> => {
  const campaignIds = fromKey(key);
  const out = new Set<string>();
  if (!campaignIds.length) return out;
  const { data: camps, error } = await createAdminClient().from("campaigns").select("id, status, end_date, budget_cents, max_creators").in("id", campaignIds);
  if (error) reportError("creatorTodo: contraofertas abiertas", error);
  const avail = await availabilityOf(camps ?? []);
  for (const c of camps ?? []) if (avail.get(c.id)?.availability === "abierta") out.add(c.id);
  return out;
});

/** ¿Perfil aprobado? Sin él no puede pegar el enlace de la publicación (submit_publication) ni subir vídeos. */
const isApproved = cache(async (userId: string): Promise<boolean> => {
  const { data, error } = await createAdminClient().from("creators").select("review_status").eq("user_id", userId).maybeSingle();
  if (error) reportError("creatorTodo: perfil", error, { userId });
  return data?.review_status === "approved";
});

/**
 * Vídeo pendiente (el primero, u otro que le haya ofrecido Ritmya): aceptado con plazo (deadline_at), al que le falta
 * algún vídeo de los pactados (videoDue) y en una campaña en la que puede subir ahora. Misma regla para el
 * contador de «Mis vídeos» y «Te toca».
 */
const firstVideoDue = cache(async (userId: string): Promise<{ id: string; campaign_id: string; deadline_at: string | null; decided_at: string | null }[]> => {
  const admin = createAdminClient();
  const { data: apps, error } = await admin.from("campaign_applications").select("id, campaign_id, deadline_at, decided_at, videos_allowed").eq("creator_id", userId).eq("status", "accepted").not("deadline_at", "is", null).limit(200);
  if (error) reportError("creatorTodo: primer vídeo", error, { userId });
  if (!apps?.length) return [];
  const ids = [...new Set(apps.map((a) => a.campaign_id))];
  const [{ data: vids, error: e2 }, open] = await Promise.all([
    admin.from("campaign_videos").select("campaign_id, status").eq("creator_id", userId).in("campaign_id", ids).not("status", "in", "(rejected,cancelled)"),
    uploadableCampaigns(userId, ids),
  ]);
  if (e2) {
    reportError("creatorTodo: primer vídeo (vídeos)", e2, { userId });
    return [];
  }
  return apps.filter((a) => open.has(a.campaign_id) && videoDue(a, (vids ?? []).filter((v) => v.campaign_id === a.campaign_id)));
});

export type CreatorTodoKind = "counter" | "changes" | "publish" | "failed" | "first" | "event";

export interface CreatorTodoItem {
  id: string;
  kind: CreatorTodoKind;
  campaignId: string;
  campaignName: string;
  /** Importe de la contraoferta (solo «counter»). */
  cents: number | null;
  /** Plazo para publicar («publish» y «failed»), para subir el primer vídeo («first») o fecha del evento («event»). */
  deadline: string | null;
  /** Desde cuándo está pendiente. */
  since: string | null;
}

/**
 * Contadores del menú: «Campañas» (contraofertas) y «Mis vídeos» (primer vídeo, cambios pedidos y publicaciones
 * pendientes). Una sola llamada a la función SQL creator_pending_counts (20261105200100), con la misma regla que
 * creatorTodo: contraofertas de campañas abiertas; primer vídeo y cambios pedidos solo donde puede subir ahora
 * (uploadState, sin bolsa corta); publicaciones pendientes solo con el perfil aprobado. Si falla, ceros (el menú no
 * enseña número).
 */
export async function creatorPendingCounts(userId: string): Promise<{ campaigns: number; videos: number }> {
  const { data, error } = await createAdminClient().rpc("creator_pending_counts", { p_creator: userId }).maybeSingle();
  if (error) reportError("creatorPendingCounts", error, { userId });
  return { campaigns: data?.campaigns ?? 0, videos: data?.videos ?? 0 };
}

/**
 * Lista de pendientes para el Inicio, lo más urgente primero (publicaciones con plazo y enlaces rechazados). Dos tandas
 * de consultas en vez de cinco seguidas (audio de Joan, 10/12/2026: la app «va lenta»), y una sola vez por petición
 * aunque la pidan el panel y la página.
 */
export const creatorTodo = cache(async (userId: string): Promise<CreatorTodoItem[]> => {
  const admin = createAdminClient();
  const [{ data: apps, error: e1 }, { data: vids, error: e2 }, { data: evApps, error: e3 }, first, approved] = await Promise.all([
    admin.from("campaign_applications").select("id, campaign_id, counter_cents, markup_pct, decided_at").eq("creator_id", userId).eq("status", "countered").order("decided_at").limit(50),
    admin
      .from("campaign_videos")
      .select("id, campaign_id, status, publication_status, publish_deadline_at, decided_at")
      .eq("creator_id", userId)
      .or("status.eq.changes_requested,and(status.eq.approved,publication_status.in.(pending,failed))")
      .order("decided_at")
      .limit(50),
    // Eventos en los que le han aceptado y aún no se han celebrado (#438): campaignId/campaignName son el evento.
    EVENTS_ENABLED
      ? admin.from("event_applications").select("id, event_id, decided_at").eq("creator_id", userId).eq("status", "accepted").limit(50)
      : Promise.resolve({ data: [] as { id: string; event_id: string; decided_at: string | null }[], error: null }),
    firstVideoDue(userId),
    isApproved(userId),
  ]);
  if (e1) reportError("creatorTodo: contraofertas", e1, { userId });
  if (e2) reportError("creatorTodo: vídeos", e2, { userId });
  if (e3) reportError("creatorTodo: eventos", e3, { userId });
  const evIds = (evApps ?? []).map((a) => a.event_id);
  const ids = [...new Set([...(apps ?? []).map((a) => a.campaign_id), ...(vids ?? []).map((v) => v.campaign_id), ...first.map((a) => a.campaign_id)])];
  // Nombres, disponibilidad y eventos a la vez.
  const [{ data: camps }, open, openCounters, { data: evs }] = await Promise.all([
    ids.length ? admin.from("campaigns").select("id, name").in("id", ids) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    uploadableCampaigns(userId, [...new Set((vids ?? []).filter((v) => v.status === "changes_requested").map((v) => v.campaign_id))]),
    openCampaigns([...new Set((apps ?? []).map((a) => a.campaign_id))]),
    evIds.length
      ? admin.from("events").select("id, title, starts_at").in("id", evIds).in("status", ["published", "closed"]).gt("starts_at", new Date().toISOString())
      : Promise.resolve({ data: [] as { id: string; title: string; starts_at: string }[] }),
  ]);
  const name = (id: string) => camps?.find((c) => c.id === id)?.name ?? "Campaña";
  const counterHours = (await getCampaignFlow().catch(() => null))?.counter_hours ?? 24;
  const items: CreatorTodoItem[] = [
    // Sin el perfil aprobado no puede pegar el enlace (submit_publication): no se le pide publicar.
    ...(vids ?? [])
      .filter((v) => v.status === "approved" && approved)
      .map((v) => ({ id: v.id, kind: (v.publication_status === "failed" ? "failed" : "publish") as CreatorTodoKind, campaignId: v.campaign_id, campaignName: name(v.campaign_id), cents: null, deadline: v.publish_deadline_at, since: v.decided_at }))
      .sort((a, b) => (a.deadline ?? "9").localeCompare(b.deadline ?? "9")),
    ...first
      .map((a) => ({ id: a.id, kind: "first" as const, campaignId: a.campaign_id, campaignName: name(a.campaign_id), cents: null, deadline: a.deadline_at, since: a.decided_at }))
      .sort((a, b) => (a.deadline ?? "9").localeCompare(b.deadline ?? "9")),
    ...(apps ?? []).filter((a) => openCounters.has(a.campaign_id)).map((a) => ({ id: a.id, kind: "counter" as const, campaignId: a.campaign_id, campaignName: name(a.campaign_id), cents: creatorShareCents(a.counter_cents, a.markup_pct), deadline: counterDeadline(a.decided_at, counterHours), since: a.decided_at })),
    ...(vids ?? [])
      .filter((v) => v.status === "changes_requested" && open.has(v.campaign_id))
      .map((v) => ({ id: v.id, kind: "changes" as const, campaignId: v.campaign_id, campaignName: name(v.campaign_id), cents: null, deadline: null, since: v.decided_at })),
    ...(evs ?? [])
      .map((e) => ({ id: e.id, kind: "event" as const, campaignId: e.id, campaignName: e.title, cents: null, deadline: e.starts_at, since: (evApps ?? []).find((a) => a.event_id === e.id)?.decided_at ?? null }))
      .sort((a, b) => (a.deadline ?? "9").localeCompare(b.deadline ?? "9")),
  ];
  return items;
});
