import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { dbErrorMessage, reportError } from "@/lib/db";
import { formatMoney } from "@/lib/pricing";
import { closeCampaign, mailAdmins } from "@/lib/campaign-flow";
import { cancelEvent, closeEvent } from "@/lib/event-flow";
import { mailInfo, memberRemovedMail, sendEmail } from "@/lib/email";
import { siteUrl } from "@/lib/env";

/**
 * Borrado desde el admin «aunque tenga cosas pendientes» (reunión del 10/11/2026): primero se explica qué hay
 * pendiente y, con una segunda confirmación, se resuelve lo pendiente con los flujos de siempre y se borra.
 *
 * El dinero nunca se borra: earnings, org_transactions, org_invoices, payouts y payment_orders tienen las claves
 * foráneas en RESTRICT (20261104090000_integridad_dinero.sql, #19) y hay que conservarlos por obligación contable
 * (Código de Comercio art. 30 y LGT: 6 años). Lo que tiene historial de dinero no se puede borrar del todo: queda
 * cerrado (campaña cancelada; organización pausada, sin equipo y sin datos de contacto) con su historial.
 */

export type Actor = { id: string; name: string; email: string };

const OPEN_CAMPAIGN = ["pending_review", "pending_approval", "approved", "active", "paused"] as const;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const list = (parts: string[]) => (parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} y ${parts[parts.length - 1]}`);

/* ---------- Campañas ---------- */

export type CampaignPending = {
  name: string;
  orgId: string;
  status: string;
  applications: number;
  inside: number;
  videos: number;
  inReview: number;
  approved: number;
  earnings: number;
  charges: number;
  /** Tiene dinero (pagos a creadores o cargos a la organización): no se puede borrar, solo cancelar. */
  hasMoney: boolean;
  /** Sin cerrar (ni terminada ni cancelada) y con algo dentro: hay que cancelarla antes (avisos a los creadores). */
  open: boolean;
};

export async function campaignPending(campaignId: string): Promise<{ ok: true; p: CampaignPending | null } | { ok: false; error: string }> {
  const admin = createAdminClient();
  const head = { count: "exact" as const, head: true };
  const [c, apps, inside, videos, inReview, approved, earnings, charges, videoMoney] = await Promise.all([
    admin.from("campaigns").select("name, org_id, status").eq("id", campaignId).maybeSingle(),
    admin.from("campaign_applications").select("id", head).eq("campaign_id", campaignId),
    admin.from("campaign_applications").select("id", head).eq("campaign_id", campaignId).eq("status", "accepted"),
    admin.from("campaign_videos").select("id", head).eq("campaign_id", campaignId),
    admin.from("campaign_videos").select("id", head).eq("campaign_id", campaignId).in("status", ["submitted", "changes_requested"]),
    admin.from("campaign_videos").select("id", head).eq("campaign_id", campaignId).eq("status", "approved"),
    admin.from("earnings").select("id", head).eq("campaign_id", campaignId),
    admin.from("org_transactions").select("id", head).eq("campaign_id", campaignId),
    admin.from("campaign_videos").select("id", head).eq("campaign_id", campaignId).or("earning_id.not.is.null,bonus_earning_id.not.is.null"),
  ]);
  const err = c.error ?? apps.error ?? inside.error ?? videos.error ?? inReview.error ?? approved.error ?? earnings.error ?? charges.error ?? videoMoney.error;
  // Si un recuento falla no se sabe qué tiene: no se sigue (#348).
  if (err) return { ok: false, error: dbErrorMessage(err) };
  if (!c.data) return { ok: true, p: null };
  const p = {
    name: c.data.name,
    orgId: c.data.org_id,
    status: c.data.status,
    applications: apps.count ?? 0,
    inside: inside.count ?? 0,
    videos: videos.count ?? 0,
    inReview: inReview.count ?? 0,
    approved: approved.count ?? 0,
    earnings: earnings.count ?? 0,
    charges: charges.count ?? 0,
    hasMoney: (earnings.count ?? 0) + (charges.count ?? 0) + (videoMoney.count ?? 0) > 0,
    open: false,
  };
  // Solo se cancela si hay algo que cerrar (creadores a los que avisar o dinero); vacía se borra sin más, como antes.
  p.open = (p.status !== "finished" && p.status !== "cancelled") && (p.applications + p.videos > 0 || p.hasMoney);
  return { ok: true, p };
}

/** Lo pendiente, en una frase («3 propuestas (1 creador dentro), 2 vídeos (1 en revisión) y 2 cargos a la organización»). */
export function describeCampaignPending(p: CampaignPending): string {
  const parts: string[] = [];
  if (p.applications) parts.push(`${plural(p.applications, "propuesta", "propuestas")}${p.inside ? ` (${plural(p.inside, "creador dentro", "creadores dentro")})` : ""}`);
  if (p.videos) parts.push(`${plural(p.videos, "vídeo", "vídeos")}${p.inReview || p.approved ? ` (${list([p.inReview ? `${p.inReview} en revisión` : "", p.approved ? `${p.approved} ${p.approved === 1 ? "aprobado" : "aprobados"}` : ""].filter(Boolean))})` : ""}`);
  if (p.earnings) parts.push(plural(p.earnings, "pago a creadores", "pagos a creadores"));
  if (p.charges) parts.push(plural(p.charges, "cargo a la organización", "cargos a la organización"));
  return list(parts);
}

/** Qué pasará con la segunda confirmación (texto para el admin). */
export function campaignForceEffect(p: CampaignPending): string {
  const cancel = p.open ? "se cancela (se avisa a los creadores y se cierran propuestas y vídeos sin aprobar)" : "";
  if (p.hasMoney) return `No se puede borrar del todo: sus pagos y cargos hay que conservarlos por ley. Si sigues, ${cancel || "queda como está"} y se conserva su historial.`;
  return `Si sigues, ${cancel ? `${cancel} y ` : ""}se borra con sus propuestas y vídeos.`;
}

/**
 * Cancela (si hace falta) y borra una campaña. Con dinero no se borra: queda cancelada con su historial.
 * Los vídeos en revisión se cierran antes (close_campaign no cancela con vídeos en revisión), como al cancelar desde
 * la ficha (setCampaignStatus). Lo comprueba y avisa quien llama (permisos y auditoría).
 */
export async function forceRemoveCampaign(actor: Actor, campaignId: string, reason: string): Promise<{ ok: boolean; error?: string; mode?: "deleted" | "cancelled" | "kept"; info?: string }> {
  const admin = createAdminClient();
  const r = await campaignPending(campaignId);
  if (!r.ok) return { ok: false, error: r.error };
  const p = r.p;
  if (!p) return { ok: false, error: "Campaña no encontrada." };
  let cancelled = false;
  if (p.open) {
    if (p.inReview) {
      const now = new Date().toISOString();
      const { error } = await admin.from("campaign_videos").update({ status: "rejected", org_comment: "Campaña cancelada", decided_by: actor.id, decided_at: now }).eq("campaign_id", campaignId).in("status", ["submitted", "changes_requested"]);
      if (error) return { ok: false, error: `No se han podido cerrar sus vídeos en revisión: ${dbErrorMessage(error)}` };
    }
    const c = await closeCampaign(actor, "admin", campaignId, reason);
    if (!c.ok) return { ok: false, error: `No se ha podido cancelar: ${c.error}` };
    cancelled = true;
  }
  if (p.hasMoney) return { ok: true, mode: cancelled ? "cancelled" : "kept" };

  // Sin dinero: fuera vídeos (y sus archivos), propuestas y la campaña. Las demás tablas caen en cascada o quedan a null.
  const { data: files } = await admin.from("campaign_videos").select("file_path").eq("campaign_id", campaignId).not("file_path", "is", null);
  const steps = [
    () => admin.from("campaign_videos").delete().eq("campaign_id", campaignId),
    () => admin.from("campaign_applications").delete().eq("campaign_id", campaignId),
    () => admin.from("campaigns").delete().eq("id", campaignId),
  ];
  for (const step of steps) {
    const { error } = await step();
    // Algo con dinero que no se ha visto en el recuento (clave RESTRICT): se queda cancelada con su historial.
    if (error) {
      reportError("borrar campaña", error, { campaignId });
      return { ok: true, mode: cancelled ? "cancelled" : "kept", info: "Tiene registros que hay que conservar: no se ha podido borrar del todo." };
    }
  }
  const paths = (files ?? []).map((f) => f.file_path).filter((x): x is string => !!x);
  if (paths.length) {
    const { error } = await admin.storage.from("privado").remove(paths);
    if (error) reportError("borrar campaña: archivos de vídeo", error, { campaignId });
  }
  return { ok: true, mode: "deleted" };
}

/* ---------- Equipos de organizaciones ---------- */

export type Membership = { id: string; orgId: string; orgName: string; role: string; status: string; others: number };

/** Equipos (activos o invitados) en los que está una persona, con cuántas personas activas más hay en cada uno. */
export async function membershipsOf(userId: string): Promise<{ ok: true; rows: Membership[] } | { ok: false; error: string }> {
  const admin = createAdminClient();
  const { data, error } = await admin.from("organization_members").select("id, org_id, role, status, organizations(name)").eq("user_id", userId).in("status", ["active", "invited"]);
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const rows: Membership[] = [];
  for (const m of data ?? []) {
    const { count } = await admin.from("organization_members").select("id", { count: "exact", head: true }).eq("org_id", m.org_id).eq("status", "active").neq("user_id", userId);
    const org = m.organizations as { name: string } | { name: string }[] | null;
    rows.push({ id: m.id, orgId: m.org_id, orgName: (Array.isArray(org) ? org[0]?.name : org?.name) ?? "una organización", role: m.role, status: m.status, others: count ?? 0 });
  }
  return { ok: true, rows };
}

/**
 * Saca a una persona de sus equipos. Si era la única responsable y queda más gente, pasa a serlo la persona activa
 * más antigua (el trigger org_members_keep_owner no deja una organización sin responsable); si no queda nadie, la
 * organización se pausa y se avisa a los admins (como removeArtistAccount).
 */
export async function leaveOrganizations(userId: string, rows: Membership[]): Promise<{ ok: boolean; error?: string; paused: string[] }> {
  const admin = createAdminClient();
  const paused: string[] = [];
  for (const m of rows) {
    const { data: others, error: oe } = await admin.from("organization_members").select("id, role").eq("org_id", m.orgId).eq("status", "active").neq("user_id", userId).order("joined_at", { ascending: true });
    if (oe) return { ok: false, error: dbErrorMessage(oe), paused };
    if (m.role === "owner" && m.status === "active" && others?.length && !others.some((o) => o.role === "owner")) {
      const { error } = await admin.from("organization_members").update({ role: "owner" }).eq("id", others[0].id);
      if (error) return { ok: false, error: `No se ha podido nombrar otro responsable en ${m.orgName}: ${dbErrorMessage(error)}`, paused };
    }
    const { error } = await admin.from("organization_members").update({ status: "removed" }).eq("id", m.id);
    if (error) return { ok: false, error: `No se ha podido sacar del equipo de ${m.orgName}: ${dbErrorMessage(error)}`, paused };
    if (!others?.length) {
      const { error: pe } = await admin.from("organizations").update({ status: "paused" }).eq("id", m.orgId);
      if (pe) reportError("baja: pausar organización", pe, { orgId: m.orgId });
      else {
        paused.push(m.orgName);
        mailAdmins("organización sin equipo", { name: "Ritmya", email: "hola@ritmya.com" }, `${m.orgName} se ha quedado sin nadie en el equipo (baja desde el admin) y queda pausada.`, `${siteUrl()}/app/admin/artistas/${m.orgId}`);
      }
    }
  }
  return { ok: true, paused };
}

/* ---------- Organizaciones ---------- */

export const ORG_GONE_SUFFIX = " (dada de baja)";

export type OrgPending = {
  name: string;
  campaigns: { id: string; name: string; status: string }[];
  openCampaigns: number;
  transactions: number;
  invoices: number;
  paymentOrders: number;
  balanceCents: number;
  members: number;
  openEvents: { id: string; status: string }[];
  /** Ya tiene historial de dinero: no se puede borrar del todo. */
  hasMoney: boolean;
};

export async function orgPending(orgId: string): Promise<{ ok: true; p: OrgPending | null } | { ok: false; error: string }> {
  const admin = createAdminClient();
  const head = { count: "exact" as const, head: true };
  const [o, camps, txs, invoices, orders, members, events, balance] = await Promise.all([
    admin.from("organizations").select("name").eq("id", orgId).maybeSingle(),
    admin.from("campaigns").select("id, name, status").eq("org_id", orgId),
    admin.from("org_transactions").select("id", head).eq("org_id", orgId),
    admin.from("org_invoices").select("id", head).eq("org_id", orgId),
    admin.from("payment_orders").select("id", head).eq("org_id", orgId),
    admin.from("organization_members").select("id", head).eq("org_id", orgId).in("status", ["active", "invited"]),
    admin.from("events").select("id, status").eq("org_id", orgId).in("status", ["draft", "pending_review", "published"]),
    admin.rpc("org_balance", { p_org: orgId }),
  ]);
  const err = o.error ?? camps.error ?? txs.error ?? invoices.error ?? orders.error ?? members.error ?? events.error ?? balance.error;
  if (err) return { ok: false, error: dbErrorMessage(err) };
  if (!o.data) return { ok: true, p: null };
  const campaigns = camps.data ?? [];
  const p: OrgPending = {
    name: o.data.name,
    campaigns,
    openCampaigns: campaigns.filter((c) => (OPEN_CAMPAIGN as readonly string[]).includes(c.status)).length,
    transactions: txs.count ?? 0,
    invoices: invoices.count ?? 0,
    paymentOrders: orders.count ?? 0,
    balanceCents: Number(balance.data ?? 0),
    members: members.count ?? 0,
    openEvents: events.data ?? [],
    hasMoney: (txs.count ?? 0) + (invoices.count ?? 0) + (orders.count ?? 0) > 0,
  };
  return { ok: true, p };
}

export function describeOrgPending(p: OrgPending): string {
  const parts: string[] = [];
  if (p.campaigns.length) parts.push(`${plural(p.campaigns.length, "campaña", "campañas")}${p.openCampaigns ? ` (${p.openCampaigns} ${p.openCampaigns === 1 ? "abierta" : "abiertas"})` : ""}`);
  if (p.openEvents.length) parts.push(plural(p.openEvents.length, "evento sin cerrar", "eventos sin cerrar"));
  if (p.members) parts.push(plural(p.members, "persona en el equipo", "personas en el equipo"));
  if (p.transactions) parts.push(plural(p.transactions, "movimiento de saldo", "movimientos de saldo"));
  if (p.invoices) parts.push(plural(p.invoices, "factura", "facturas"));
  if (p.paymentOrders) parts.push(plural(p.paymentOrders, "pago con tarjeta", "pagos con tarjeta"));
  if (p.balanceCents) parts.push(`saldo de ${formatMoney(p.balanceCents)}`);
  return list(parts);
}

export function orgForceEffect(p: OrgPending): string {
  const steps = [p.openCampaigns ? "se cancelan sus campañas abiertas" : "", p.openEvents.length ? "se cancelan sus eventos" : "", p.members ? "se quita a su equipo (se le avisa por email)" : ""].filter(Boolean);
  const first = steps.length ? `${list(steps)} y ` : "";
  if (p.hasMoney) {
    return `No se puede borrar del todo: sus movimientos, facturas y pagos hay que conservarlos 6 años por ley. Si sigues, ${first}queda dada de baja: pausada, sin equipo ni datos de contacto, con sus datos fiscales y su historial.${p.balanceCents > 0 ? ` Le quedan ${formatMoney(p.balanceCents)} de saldo: devuélveselos si los pide.` : ""}`;
  }
  return `Si sigues, ${first}se borra con sus campañas.`;
}

/** Cancela los eventos abiertos (los ya celebrados se cierran). Devuelve los errores, si los hay. */
export async function closeOrgEvents(actorId: string, events: { id: string; status: string }[], reason: string): Promise<string[]> {
  const errors: string[] = [];
  for (const e of events) {
    const r = await cancelEvent(actorId, "admin", e.id, reason);
    if (r.ok) continue;
    const c = await closeEvent(actorId, e.id);
    if (!c.ok) errors.push(r.error ?? c.error ?? "evento");
  }
  return errors;
}

/** Quita a todo el equipo (primero los miembros y luego los responsables, por org_members_keep_owner) y les avisa. */
export async function removeWholeTeam(orgId: string, orgName: string): Promise<{ ok: boolean; error?: string; removed: number; mailFailed: string[] }> {
  const admin = createAdminClient();
  const { data, error } = await admin.from("organization_members").select("id, email, full_name, role, status").eq("org_id", orgId).in("status", ["active", "invited"]);
  if (error) return { ok: false, error: dbErrorMessage(error), removed: 0, mailFailed: [] };
  const rows = [...(data ?? [])].sort((a, b) => (a.role === "owner" ? 1 : 0) - (b.role === "owner" ? 1 : 0));
  const mailFailed: string[] = [];
  let removed = 0;
  for (const m of rows) {
    const { error: e } = await admin.from("organization_members").update({ status: "removed" }).eq("id", m.id);
    if (e) return { ok: false, error: `No se ha podido quitar a ${m.full_name || m.email} del equipo: ${dbErrorMessage(e)}`, removed, mailFailed };
    removed++;
    if (m.status !== "active" || !m.email) continue;
    const r = await sendEmail(memberRemovedMail(m.email, m.full_name ?? "", orgName), { org_id: orgId });
    if (!r.ok && !r.skipped) mailFailed.push(mailInfo(r, m.email));
  }
  return { ok: true, removed, mailFailed };
}
