import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail, simpleMail } from "@/lib/email";
import { deliveryLabel } from "@/lib/economics";
import { formatMoney } from "@/lib/pricing";
import { siteUrl } from "@/lib/env";
import { checked, dbErrorMessage, logActivity, reportError } from "@/lib/db";
import type { CampaignBudget, OrgMoneySummary } from "@/lib/database.types";

/**
 * Lógica compartida de campañas (la usan el admin y el equipo de la organización):
 * negociación de precio por vídeo y revisión de vídeos con cobro automático.
 * Todo lo que mueve dinero o cambia estados con carreras posibles va por funciones RPC transaccionales
 * (supabase/migrations/*_rpc_dinero.sql); aquí quedan los avisos por correo, que se envían tras el commit.
 */

async function creatorEmail(id: string) {
  const admin = createAdminClient();
  const [{ data: u }, { data: c }] = await Promise.all([admin.auth.admin.getUserById(id), admin.from("creators").select("display_name").eq("user_id", id).maybeSingle()]);
  return { email: u?.user?.email ?? null, name: c?.display_name ?? "creador" };
}

export async function notifyOrg(orgId: string, subject: string, text: string, href: string): Promise<number> {
  const admin = createAdminClient();
  const { data: members, error } = await admin.from("organization_members").select("email, full_name").eq("org_id", orgId).eq("status", "active");
  if (error) reportError("notifyOrg: miembros", error, { orgId });
  let sent = 0;
  for (const m of members ?? []) {
    const r = await sendEmail(simpleMail(m.email, subject, `Hola ${m.full_name ?? ""}, ${text}`, { label: "Ver en mi panel", href }));
    if (r.ok) sent++;
  }
  return sent;
}

export type Decision = { action: "accept" } | { action: "counter"; counter_cents: number; note?: string } | { action: "reject"; note?: string };

/** Acepta, contraoferta o rechaza la propuesta de un creador. `by` = "org" | "admin". */
export async function decideApplication(actorId: string, by: "org" | "admin", appId: string, d: Decision): Promise<{ ok: boolean; error?: string }> {
  const admin = createAdminClient();
  const { data: app } = await admin.from("campaign_applications").select("id, campaign_id, creator_id, status").eq("id", appId).maybeSingle();
  if (!app) return { ok: false, error: "Propuesta no encontrada." };
  const { data: c } = await admin.from("campaigns").select("id, name").eq("id", app.campaign_id).maybeSingle();
  if (!c) return { ok: false, error: "Campaña no encontrada." };
  const href = `${siteUrl()}/app/creador/campanas`;

  if (d.action === "accept") {
    // Precio, max_creators, plazo y activación de la campaña, en una transacción con la campaña bloqueada.
    const { data, error } = await admin.rpc("accept_application", { p_app: appId, p_actor: actorId, p_by: by });
    if (error) return { ok: false, error: dbErrorMessage(error) };
    const r = data as { price_cents: number; delivery_days: number };
    const { email } = await creatorEmail(app.creator_id);
    if (email) await sendEmail(simpleMail(email, `¡Estás dentro! ${c.name}`, `Han aceptado tu propuesta de ${formatMoney(r.price_cents)} por vídeo en «${c.name}». Tienes ${deliveryLabel(r.delivery_days)} para subir tu primer vídeo desde Mis vídeos.`, { label: "Subir mi vídeo", href: `${siteUrl()}/app/creador/videos` }));
    return { ok: true };
  }

  if (app.status === "accepted") return { ok: false, error: d.action === "counter" ? "Ya está dentro." : "Ya está dentro: para sacarlo de la campaña usa «Dar de baja»." };
  if (app.status !== "requested" && app.status !== "countered") return { ok: false, error: "Esta propuesta está cerrada (baja, retirada o rechazada). El creador tendría que volver a proponer." };
  const now = new Date().toISOString();

  if (d.action === "counter") {
    if (!d.counter_cents || d.counter_cents < 100) return { ok: false, error: "Indica la contraoferta en euros." };
    // Update condicionado al estado que hemos leído: si otra persona ya decidió, no se pisa.
    const { data: rows, error } = await admin
      .from("campaign_applications")
      .update({ status: "countered", counter_cents: d.counter_cents, counter_note: d.note || null, decided_by: actorId, decided_at: now })
      .eq("id", appId)
      .in("status", ["requested", "countered"])
      .select("id");
    if (error) return { ok: false, error: dbErrorMessage(error) };
    if (!rows?.length) return { ok: false, error: "La propuesta acaba de cambiar. Recarga la página." };
    await logActivity(actorId, `application.countered_by_${by}`, "campaign", c.id, { application: appId, counter: d.counter_cents });
    const { email } = await creatorEmail(app.creator_id);
    if (email) await sendEmail(simpleMail(email, `Contraoferta en ${c.name}`, `Te proponen ${formatMoney(d.counter_cents)} por vídeo en «${c.name}»${d.note ? ` (${d.note})` : ""}. Entra para aceptarla o enviar otra propuesta.`, { label: "Responder", href }));
    return { ok: true };
  }

  const { data: rows, error } = await admin
    .from("campaign_applications")
    .update({ status: "rejected", counter_note: d.note || null, decided_by: actorId, decided_at: now })
    .eq("id", appId)
    .in("status", ["requested", "countered"])
    .select("id");
  if (error) return { ok: false, error: dbErrorMessage(error) };
  if (!rows?.length) return { ok: false, error: "La propuesta acaba de cambiar. Recarga la página." };
  await logActivity(actorId, `application.rejected_by_${by}`, "campaign", c.id, { application: appId });
  const { email } = await creatorEmail(app.creator_id);
  if (email) await sendEmail(simpleMail(email, `Campaña ${c.name}: esta vez no`, `Gracias por tu propuesta en «${c.name}». Esta vez han elegido otros perfiles. Sigue atento: hay campañas nuevas cada semana.`, { label: "Ver campañas", href }));
  return { ok: true };
}

/**
 * Aprueba, pide cambios o rechaza un vídeo. Aprobar = función approve_video: cobro al creador + cargo a la
 * organización + vídeo aprobado + referido, en una transacción, con el precio de la propuesta aceptada.
 */
export async function reviewVideo(actorId: string, by: "org" | "admin", videoId: string, status: "approved" | "changes_requested" | "rejected", comment?: string): Promise<{ ok: boolean; error?: string; info?: string }> {
  const admin = createAdminClient();
  const { data: v } = await admin.from("campaign_videos").select("id, campaign_id, creator_id").eq("id", videoId).maybeSingle();
  if (!v) return { ok: false, error: "Vídeo no encontrado." };
  const { data: c } = await admin.from("campaigns").select("name").eq("id", v.campaign_id).maybeSingle();
  const name = c?.name ?? "la campaña";

  if (status === "approved") {
    const { data, error } = await admin.rpc("approve_video", { p_video: videoId, p_actor: actorId, p_by: by, p_comment: comment || null });
    if (error) return { ok: false, error: dbErrorMessage(error) };
    // Borrador aprobado (#291): el creador ya puede publicarlo y pegar el enlace. Con pay_on = 'publication' el pago
    // llega al verificar la publicación.
    const r = data as { price_cents: number; paid?: boolean; publish_deadline_at?: string | null };
    const paid = r.paid !== false;
    const deadline = r.publish_deadline_at ? new Date(r.publish_deadline_at).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Madrid" }) : null;
    const { email } = await creatorEmail(v.creator_id);
    if (email) {
      await sendEmail(
        simpleMail(
          email,
          `Borrador aprobado · ${name}`,
          `Tu vídeo en «${name}» está aprobado.${paid ? ` Tienes ${formatMoney(r.price_cents)} nuevos disponibles en Mi dinero.` : ` Cobrarás ${formatMoney(r.price_cents)} cuando comprobemos la publicación.`} Ahora publícalo en tu red con el sound y los hashtags de la campaña y pega el enlace en Mis vídeos${deadline ? ` antes del ${deadline}` : ""}.${comment ? ` Comentario: ${comment}` : ""}`,
          { label: "Publicar y pegar el enlace", href: `${siteUrl()}/app/creador/videos` },
        ),
      );
    }
    return { ok: true, info: paid ? `${formatMoney(r.price_cents)} al creador, descontados de la bolsa. Ahora tiene que publicarlo y pegar el enlace.` : `Aprobado. ${formatMoney(r.price_cents)} quedan comprometidos en la bolsa y se pagan al verificar la publicación.` };
  }

  const { error } = await admin.rpc("decide_video", { p_video: videoId, p_actor: actorId, p_by: by, p_status: status, p_comment: comment || null });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const { email } = await creatorEmail(v.creator_id);
  if (email) {
    await sendEmail(
      status === "changes_requested"
        ? simpleMail(email, `Cambios en tu vídeo · ${name}`, `Piden cambios en tu vídeo de «${name}»${comment ? `: ${comment}` : ""}. Súbelo de nuevo desde Mis vídeos cuando lo tengas.`, { label: "Mis vídeos", href: `${siteUrl()}/app/creador/videos` })
        : simpleMail(email, `Vídeo no aprobado · ${name}`, `No han aprobado tu vídeo de «${name}»${comment ? `: ${comment}` : ""}. Puedes grabar otro distinto y subirlo.`, { label: "Mis vídeos", href: `${siteUrl()}/app/creador/videos` }),
    );
  }
  return { ok: true };
}

/** Saldo de una organización = suma de todos sus movimientos (calculada en SQL, sin tope de filas). */
export async function orgBalance(orgId: string): Promise<number> {
  const { data, error } = await createAdminClient().rpc("org_balance", { p_org: orgId });
  if (error) {
    reportError("org_balance", error, { orgId });
    return 0;
  }
  return Number(data ?? 0);
}

/** Desglose del saldo de la organización (ingresos, servicio, vídeos, devoluciones y ajustes). */
export async function orgMoneySummary(orgId: string): Promise<OrgMoneySummary> {
  const { data, error } = await createAdminClient().rpc("org_money_summary", { p_org: orgId });
  if (error) reportError("org_money_summary", error, { orgId });
  return (data as unknown as OrgMoneySummary) ?? { balance_cents: 0, deposits_cents: 0, fees_cents: 0, charges_cents: 0, refunds_cents: 0, adjustments_cents: 0, movements: 0, credit_limit_cents: 0 };
}

/** Bolsa de la campaña: gastado (en neto), pendiente de aprobar y libre. Misma base que el control al aprobar. */
export async function campaignBudget(campaignId: string): Promise<CampaignBudget> {
  const { data, error } = await createAdminClient().rpc("campaign_budget", { p_campaign: campaignId });
  if (error) reportError("campaign_budget", error, { campaignId });
  return (data as unknown as CampaignBudget) ?? { budget_cents: null, spent_cents: 0, pending_cents: 0, pending_videos: 0, free_cents: null, charges_cents: 0 };
}

/** Da de baja a un creador de una campaña (org o admin) con motivo. No toca los vídeos ya aprobados y pagados. */
export async function removeCreatorFromCampaign(actorId: string, by: "org" | "admin", appId: string, reason: string): Promise<{ ok: boolean; error?: string }> {
  const admin = createAdminClient();
  const { data: app } = await admin.from("campaign_applications").select("id, campaign_id, creator_id, status").eq("id", appId).maybeSingle();
  if (!app) return { ok: false, error: "No encontrado." };
  if (app.status === "removed") return { ok: false, error: "Ya está dado de baja." };
  const { data: c } = await admin.from("campaigns").select("id, name").eq("id", app.campaign_id).maybeSingle();
  const now = new Date().toISOString();
  const { error } = await admin.from("campaign_applications").update({ status: "removed", counter_note: reason, decided_by: actorId, decided_at: now }).eq("id", appId).neq("status", "removed");
  if (error) return { ok: false, error: dbErrorMessage(error) };
  checked(
    "baja: rechazar vídeos pendientes",
    await admin.from("campaign_videos").update({ status: "rejected", org_comment: `Baja de la campaña: ${reason}` }).eq("application_id", appId).in("status", ["submitted", "changes_requested"]),
  );
  await logActivity(actorId, `application.removed_by_${by}`, "campaign", app.campaign_id, { application: appId, reason });
  const { email } = await creatorEmail(app.creator_id);
  if (email && c) await sendEmail(simpleMail(email, `Baja en la campaña ${c.name}`, `Te han dado de baja de «${c.name}». Motivo: ${reason}. Los vídeos ya aprobados se mantienen pagados.`, { label: "Ver campañas", href: `${siteUrl()}/app/creador/campanas` }));
  return { ok: true };
}

/** Aviso o penalización a un creador. La penalización (solo admin) resta dinero con motivo, en la misma transacción. */
export async function issueStrike(actorId: string, by: "org" | "admin", input: { creator_id: string; campaign_id?: string | null; kind: "warning" | "penalty"; reason: string; amount_cents?: number }): Promise<{ ok: boolean; error?: string; count?: number }> {
  const admin = createAdminClient();
  if (input.kind === "penalty" && by !== "admin") return { ok: false, error: "Las penalizaciones económicas solo las pone Viralizamos; tú puedes dar un aviso." };
  const cents = input.kind === "penalty" ? Math.abs(input.amount_cents ?? 0) : null;
  const { data, error } = await admin.rpc("issue_strike", { p_creator: input.creator_id, p_campaign: input.campaign_id ?? null, p_kind: input.kind, p_reason: input.reason, p_cents: cents, p_actor: actorId, p_by: by });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const count = (data as { count: number }).count;
  const { email } = await creatorEmail(input.creator_id);
  if (email) {
    const subject = input.kind === "warning" ? `Aviso en Viralizamos (${count} de 3)` : "Penalización aplicada";
    const text = input.kind === "warning"
      ? `Has recibido un aviso: ${input.reason}. Con 3 avisos revisamos tu cuenta y podemos suspenderla. Cumple los plazos y el brief para evitarlo.`
      : `Se ha aplicado una penalización de ${formatMoney(cents ?? 0)} en tu saldo. Motivo: ${input.reason}.`;
    await sendEmail(simpleMail(email, subject, text, { label: "Ver mi cuenta", href: `${siteUrl()}/app/creador/cuenta` }));
  }
  if (count >= 3 && input.kind === "warning") {
    const { adminEmails, contactNotificationMail } = await import("@/lib/email");
    const admins = adminEmails();
    if (admins.length) await sendEmail(contactNotificationMail(admins, { name: "Sistema", email: "noreply@viralizamos.es", kind: "3 avisos", message: `El creador ${input.creator_id} acumula ${count} avisos. Revisa su ficha y decide si suspenderlo.` }));
  }
  return { ok: true, count };
}
