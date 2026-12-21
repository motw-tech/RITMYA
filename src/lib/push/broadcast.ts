import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";
import { fetchAll, chunk } from "@/lib/paginate";
import { sendOnce } from "@/lib/cron/run";
import { pushToUsers, type PushResult } from "@/lib/push/send";

/**
 * Notificaciones a muchos usuarios a la vez (21/11/2026):
 *  · announceCampaign: cada campaña que se publica llega a todos los creadores aprobados (push + Avisos).
 *  · sendBroadcast: el admin manda la notificación que quiera (Ajustes → Notificaciones).
 * El push sale por pushToUsers (solo a quien tiene la app con el permiso dado); el aviso del panel se guarda para todos.
 */

export type BroadcastAudience = "creators_approved" | "creators_all" | "artists" | "everyone" | "one";

export const AUDIENCE_LABEL: Record<BroadcastAudience, string> = {
  creators_approved: "Creadores aprobados",
  creators_all: "Todos los creadores",
  artists: "Artistas (equipos de las organizaciones)",
  everyone: "Todos (creadores y artistas)",
  one: "Una persona (por email)",
};

type OrgMember = { org_id: string; user_id: string };

/** Creadores con cuenta activa; `approvedOnly`: solo los aprobados (los que pueden apuntarse a campañas). */
async function creatorIds(approvedOnly: boolean): Promise<string[]> {
  const admin = createAdminClient();
  const rows = await fetchAll((from, to) => {
    let q = admin.from("creators").select("user_id");
    q = approvedOnly ? q.eq("review_status", "approved") : q.neq("review_status", "incomplete");
    return q.order("user_id").range(from, to);
  });
  const ids = rows.map((r) => r.user_id);
  // Fuera las cuentas suspendidas (pocas: se leen aparte en lugar de cruzar todas).
  const { data: suspended, error } = await admin.from("profiles").select("id").eq("status", "suspended");
  if (error) throw error;
  const out = new Set((suspended ?? []).map((p) => p.id));
  return ids.filter((id) => !out.has(id));
}

/** Miembros activos de las organizaciones (con cuenta). */
async function orgMembers(): Promise<OrgMember[]> {
  const admin = createAdminClient();
  const rows = await fetchAll((from, to) => admin.from("organization_members").select("org_id, user_id").eq("status", "active").not("user_id", "is", null).order("id").range(from, to));
  return rows.filter((r): r is OrgMember => !!r.user_id);
}

/** Avisos en el panel de varios creadores de una vez (creator_notifications). Lanza si falla. */
async function addCreatorNotices(ids: string[], n: { title: string; body: string | null; href: string | null; kind: string }): Promise<number> {
  const admin = createAdminClient();
  let saved = 0;
  for (const part of chunk(ids, 500)) {
    const { error } = await admin.from("creator_notifications").insert(part.map((creator_id) => ({ creator_id, kind: n.kind, title: n.title.slice(0, 200), body: n.body ? n.body.slice(0, 2000) : null, href: n.href })));
    if (error) throw error;
    saved += part.length;
  }
  return saved;
}

/** Cuántas personas y cuántos iPhones con la app hay en cada público (para enseñarlo antes de enviar). */
export async function audienceCounts(): Promise<Record<Exclude<BroadcastAudience, "one">, { users: number; devices: number }>> {
  const admin = createAdminClient();
  const [approved, all, members, devices] = await Promise.all([
    creatorIds(true),
    creatorIds(false),
    orgMembers(),
    fetchAll((from, to) => admin.from("push_devices").select("user_id, token").order("token").range(from, to)),
  ]);
  const perUser = new Map<string, number>();
  for (const d of devices) perUser.set(d.user_id, (perUser.get(d.user_id) ?? 0) + 1);
  const count = (ids: Iterable<string>) => {
    const set = new Set(ids);
    let n = 0;
    for (const id of set) n += perUser.get(id) ?? 0;
    return { users: set.size, devices: n };
  };
  const artistIds = members.map((m) => m.user_id);
  return {
    creators_approved: count(approved),
    creators_all: count(all),
    artists: count(artistIds),
    everyone: count([...all, ...artistIds]),
  };
}

export interface BroadcastInput {
  audience: BroadcastAudience;
  /** Solo con audience = "one". */
  email?: string;
  title: string;
  body?: string | null;
  /** Ruta del panel que se abre al tocarla (/app/...). Sin ella, el panel de cada uno. */
  href?: string | null;
  /** Guardar también en Avisos (el de cada creador y el de cada organización). */
  saveNotice: boolean;
}

export interface BroadcastResult extends PushResult {
  users: number;
  creatorNotices: number;
  orgNotices: number;
}

/**
 * Notificación libre del admin. Con «guardar en Avisos», a las organizaciones se les crea un aviso de equipo, y ese
 * aviso ya manda el push a cada miembro (trigger org_notifications_push): a ellos no se les manda otro aquí.
 * Lanza si no se puede leer el público o guardar los avisos.
 */
export async function sendBroadcast(input: BroadcastInput): Promise<BroadcastResult> {
  const admin = createAdminClient();
  let creators: string[] = [];
  let members: OrgMember[] = [];
  let others: string[] = []; // la persona elegida si no es creador ni de ninguna organización (p. ej. un admin)

  if (input.audience === "one") {
    const { data, error } = await admin.rpc("find_user_by_email", { p_email: (input.email ?? "").trim().toLowerCase() });
    if (error) throw error;
    const id = data?.[0]?.id;
    if (!id) throw new Error("No hay ninguna cuenta con ese email.");
    const { data: p } = await admin.from("profiles").select("role").eq("id", id).maybeSingle();
    if (p?.role === "creator") creators = [id];
    else others = [id];
  } else {
    if (input.audience !== "artists") creators = await creatorIds(input.audience === "creators_approved");
    if (input.audience === "artists" || input.audience === "everyone") members = await orgMembers();
  }

  const title = input.title.trim();
  const body = input.body?.trim() || null;
  const creatorHref = input.href || "/app/creador/avisos";
  const artistHref = input.href || "/app/artista/avisos";

  let creatorNotices = 0;
  let orgNotices = 0;
  if (input.saveNotice && creators.length) creatorNotices = await addCreatorNotices(creators, { title, body, href: creatorHref, kind: "admin" });
  if (input.saveNotice && members.length) {
    const orgs = [...new Set(members.map((m) => m.org_id))];
    for (const part of chunk(orgs, 200)) {
      const { error } = await admin.from("org_notifications").insert(part.map((org_id) => ({ org_id, kind: "admin", title: title.slice(0, 200), body: body?.slice(0, 2000) ?? null, href: artistHref })));
      if (error) throw error;
      orgNotices += part.length;
    }
  }

  const memberIds = members.map((m) => m.user_id);
  const creatorSet = new Set(creators);
  // Quien es creador y además miembro de una organización recibe el push una sola vez (el de creador).
  const artistOnly = memberIds.filter((id) => !creatorSet.has(id));
  const [a, b, c] = await Promise.all([
    pushToUsers(creators, { title, body, href: creatorHref }),
    input.saveNotice ? Promise.resolve<PushResult>({ devices: 0, sent: 0, removed: 0 }) : pushToUsers(artistOnly, { title, body, href: artistHref }),
    pushToUsers(others, { title, body, href: input.href || null }),
  ]);
  return {
    users: new Set([...creators, ...memberIds, ...others]).size,
    devices: a.devices + b.devices + c.devices,
    sent: a.sent + b.sent + c.sent,
    removed: a.removed + b.removed + c.removed,
    skipped: a.skipped || b.skipped || c.skipped,
    creatorNotices,
    orgNotices,
  };
}

/**
 * Campaña recién publicada (la ven los creadores: aprobada o en marcha): aviso a todos los creadores aprobados, una
 * sola vez por campaña (sendOnce), salvo las macro (van a un único creador, que ya recibe la propuesta) y los que han
 * bloqueado a la organización o están bloqueados por ella. Nunca lanza.
 */
export async function announceCampaign(campaignId: string): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data: c, error } = await admin.from("campaigns").select("id, name, artist_name, org_id, kind, status, cpm_eur").eq("id", campaignId).maybeSingle();
    if (error) throw error;
    if (!c || c.kind === "macro" || !(c.status === "approved" || c.status === "active")) return;
    await sendOnce(`campaign-announce:${c.id}`, async () => {
      // Los bloqueos antiguos ya no se aplican («Bloquear» se quitó el 06/12/2026, C8 / A12).
      const to = await creatorIds(true);
      if (!to.length) return true;
      const title = `Nueva campaña: ${c.name}`;
      const body = `${c.artist_name ? `${c.artist_name} busca creadores para «${c.name}». ` : `«${c.name}» ya está abierta. `}${c.cpm_eur != null ? "Entra y apúntate." : "Entra y propón tu precio."}`;
      const href = `/app/creador/campanas/${c.id}`;
      await addCreatorNotices(to, { title, body, href, kind: "campaign_new" });
      await pushToUsers(to, { title, body, href });
      return true;
    });
  } catch (e) {
    reportError("announceCampaign", e, { campaignId });
  }
}

/**
 * Evento recién publicado por Ritmya (B2 de la auditoría del 21/12/2026): como announceCampaign, aviso en el panel y push
 * a todos los creadores aprobados, una sola vez por evento. Solo con los eventos activados. Nunca lanza.
 */
export async function announceEvent(eventId: string): Promise<void> {
  try {
    const { EVENTS_ENABLED } = await import("@/lib/events");
    if (!EVENTS_ENABLED) return;
    const admin = createAdminClient();
    const { data: e, error } = await admin.from("events").select("id, title, city, status").eq("id", eventId).maybeSingle();
    if (error) throw error;
    if (!e || e.status !== "published") return;
    await sendOnce(`event-announce:${e.id}`, async () => {
      const to = await creatorIds(true);
      if (!to.length) return true;
      const title = `Nuevo evento: ${e.title}`;
      const body = `«${e.title}» en ${e.city}. Entra y apúntate antes de que se acaben las plazas.`;
      const href = `/app/creador/eventos/${e.id}`;
      await addCreatorNotices(to, { title, body, href, kind: "event" });
      await pushToUsers(to, { title, body, href });
      return true;
    });
  } catch (e) {
    reportError("announceEvent", e, { eventId });
  }
}
