import "server-only";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminEmails, contactNotificationMail, sendEmail, simpleMail, type Mail } from "@/lib/email";
import { deliveryLabel } from "@/lib/economics";
import { formatMoney } from "@/lib/pricing";
import { siteUrl } from "@/lib/env";
import { dbErrorMessage, logActivity, reportError } from "@/lib/db";
import { budgetThresholdCrossed, canCounterProposal, canRejectProposal, counterOfferProblem } from "@/lib/campaign-rules";
import type { CampaignBudget, OrgMoneySummary } from "@/lib/database.types";

/**
 * Lógica compartida de campañas (la usan el admin, el equipo de la organización y el creador):
 * negociación de precio por vídeo, revisión de vídeos con cobro automático, pausa, cierre y bolsa.
 * Todo lo que mueve dinero o cambia estados con carreras posibles va por funciones RPC transaccionales
 * (supabase/migrations/*_rpc_dinero.sql y *_panel_artista.sql); aquí quedan los avisos, que se envían
 * después de responder (after), en paralelo y con los fallos registrados (#156).
 */

type Res = { ok: boolean; error?: string; info?: string };

/* ---------- Envío de avisos ---------- */

/** Envía los correos cuando la respuesta ya ha salido; los fallos quedan en activity_log (email.failed). */
function deliver(mails: Mail[], context: string) {
  if (!mails.length) return;
  after(async () => {
    const results = await Promise.allSettled(mails.map((m) => sendEmail(m)));
    const failed = results.flatMap((r, i) => (r.status === "rejected" || (r.value && !r.value.ok && !r.value.skipped) ? [{ to: mails[i].to, subject: mails[i].subject, error: r.status === "rejected" ? String(r.reason) : r.value.error }] : []));
    if (failed.length) await logActivity(null, "email.failed", "email", context, { failed });
  });
}

/** "Hola Ana, …" o "Hola, …" si no hay nombre (#253). */
const hello = (name: string | null | undefined, text: string) => `Hola${name?.trim() ? ` ${name.trim().split(" ")[0]}` : ""}, ${text}`;

async function creatorContact(id: string) {
  const admin = createAdminClient();
  const [{ data: u }, { data: c }] = await Promise.all([admin.auth.admin.getUserById(id), admin.from("creators").select("display_name").eq("user_id", id).maybeSingle()]);
  return { email: u?.user?.email ?? null, name: c?.display_name ?? null };
}

/** Correo a un creador (busca su email al enviar, fuera del camino de la respuesta). */
function mailCreator(creatorId: string, build: (name: string | null) => { subject: string; text: string; cta: { label: string; href: string } }, context: string) {
  after(async () => {
    const { email, name } = await creatorContact(creatorId);
    if (!email) return;
    const m = build(name);
    const r = await sendEmail(simpleMail(email, m.subject, m.text, m.cta));
    if (!r.ok && !r.skipped) await logActivity(null, "email.failed", "email", context, { failed: [{ to: email, subject: m.subject, error: r.error }] });
  });
}

/** Aviso a los admins de Viralizamos (contacto interno). */
function mailAdmins(kind: string, from: { name: string; email: string }, message: string) {
  const admins = adminEmails();
  if (admins.length) deliver([contactNotificationMail(admins, { name: from.name, email: from.email, kind, message })], `admins:${kind}`);
}

const relHref = (href: string) => (href.startsWith(siteUrl()) ? href.slice(siteUrl().length) || "/" : href);

/**
 * Aviso al equipo de una organización: notificación en el panel (#246) y email a cada miembro activo
 * (o solo a los responsables), enviado tras responder y en paralelo. Devuelve a cuántas personas se avisa.
 */
export async function notifyOrg(orgId: string, subject: string, text: string, href: string, opts: { kind?: string; onlyOwners?: boolean; email?: boolean; panel?: boolean } = {}): Promise<number> {
  const admin = createAdminClient();
  const rel = relHref(href);
  if (opts.panel !== false) {
    const { error: nErr } = await admin.from("org_notifications").insert({ org_id: orgId, kind: opts.kind ?? "info", title: subject.slice(0, 200), body: text.slice(0, 2000), href: rel });
    if (nErr) reportError("notifyOrg: notificación", nErr, { orgId });
  }
  if (opts.email === false) return 0;
  let q = admin.from("organization_members").select("email, full_name").eq("org_id", orgId).eq("status", "active");
  if (opts.onlyOwners) q = q.eq("role", "owner");
  const { data: members, error } = await q;
  if (error) reportError("notifyOrg: miembros", error, { orgId });
  const abs = rel.startsWith("/") ? `${siteUrl()}${rel}` : rel;
  deliver((members ?? []).map((m) => simpleMail(m.email, subject, hello(m.full_name, text), { label: "Ver en mi panel", href: abs })), `org:${orgId}`);
  return members?.length ?? 0;
}

/* ---------- Propuestas ---------- */

export type Decision = { action: "accept" } | { action: "counter"; counter_cents: number; note?: string } | { action: "reject"; note?: string };

/**
 * Acepta, contraoferta o rechaza la propuesta de un creador. `by` = "org" | "admin".
 * `expectedCents`: el precio que vio quien decide; si la propuesta cambió desde entonces, falla (#136).
 */
export async function decideApplication(actorId: string, by: "org" | "admin", appId: string, d: Decision, expectedCents?: number | null): Promise<Res> {
  const admin = createAdminClient();
  const { data: app } = await admin.from("campaign_applications").select("id, campaign_id, creator_id, status, proposed_cents").eq("id", appId).maybeSingle();
  if (!app) return { ok: false, error: "Propuesta no encontrada." };
  const { data: c } = await admin.from("campaigns").select("id, name, org_id, status").eq("id", app.campaign_id).maybeSingle();
  if (!c) return { ok: false, error: "Campaña no encontrada." };
  const creatorHref = `${siteUrl()}/app/creador/campanas`;
  const orgHref = `/app/artista/campanas/${c.id}`;
  const { data: cr } = by === "admin" ? await admin.from("creators").select("display_name").eq("user_id", app.creator_id).maybeSingle() : { data: null };
  const who = cr?.display_name ?? "un creador";

  if (d.action === "accept") {
    // Precio, max_creators, plazo y activación de la campaña, en una transacción con la campaña bloqueada.
    const { data, error } = await admin.rpc("accept_application", { p_app: appId, p_actor: actorId, p_by: by, p_expected_cents: expectedCents ?? null });
    if (error) return { ok: false, error: dbErrorMessage(error) };
    const r = data as { price_cents: number; delivery_days: number };
    mailCreator(app.creator_id, () => ({ subject: `¡Estás dentro! ${c.name}`, text: `Han aceptado tu propuesta de ${formatMoney(r.price_cents)} por vídeo en «${c.name}». Tienes ${deliveryLabel(r.delivery_days)} para subir tu primer vídeo desde Mis vídeos.`, cta: { label: "Subir mi vídeo", href: `${siteUrl()}/app/creador/videos` } }), `application:${appId}`);
    if (by === "admin") await notifyOrg(c.org_id, `Viralizamos ha aceptado a ${who} en ${c.name}`, `Viralizamos ha aceptado a ${who} en «${c.name}» a ${formatMoney(r.price_cents)} por vídeo.`, `${orgHref}?t=creadores`, { kind: "admin_decision" });
    return { ok: true, info: `Aceptado a ${formatMoney(r.price_cents)} por vídeo. Tiene ${deliveryLabel(r.delivery_days)} para subir su primer vídeo.` };
  }

  if (expectedCents != null && app.proposed_cents !== expectedCents) return { ok: false, error: "La propuesta ha cambiado. Recarga la página." };

  if (d.action === "counter") {
    const closed = canCounterProposal(app.status, c.status);
    if (closed) return { ok: false, error: closed };
    const budget = await campaignBudget(c.id);
    const problem = counterOfferProblem(d.counter_cents, app.proposed_cents, budget.free_cents);
    if (problem) return { ok: false, error: problem };
    // Update condicionado al estado y al precio que hemos leído: si otra persona ya decidió o el creador cambió su precio, no se pisa.
    let q = admin
      .from("campaign_applications")
      .update({ status: "countered", counter_cents: d.counter_cents, counter_note: d.note || null, decided_by: actorId, decided_at: new Date().toISOString() })
      .eq("id", appId)
      .in("status", ["requested", "countered"]);
    q = app.proposed_cents == null ? q.is("proposed_cents", null) : q.eq("proposed_cents", app.proposed_cents);
    const { data: rows, error } = await q.select("id");
    if (error) return { ok: false, error: dbErrorMessage(error) };
    if (!rows?.length) return { ok: false, error: "La propuesta acaba de cambiar. Recarga la página." };
    await logActivity(actorId, `application.countered_by_${by}`, "campaign", c.id, { application: appId, counter: d.counter_cents });
    mailCreator(app.creator_id, () => ({ subject: `Contraoferta en ${c.name}`, text: `Te proponen ${formatMoney(d.counter_cents)} por vídeo en «${c.name}»${d.note ? `. Nota: ${d.note}` : ""}. Entra para aceptarla o enviar otra propuesta.`, cta: { label: "Responder", href: creatorHref } }), `application:${appId}`);
    if (by === "admin") await notifyOrg(c.org_id, `Viralizamos ha hecho una contraoferta a ${who}`, `Viralizamos ha ofrecido ${formatMoney(d.counter_cents)} por vídeo a ${who} en «${c.name}».`, `${orgHref}?t=propuestas`, { kind: "admin_decision" });
    return { ok: true, info: `Contraoferta de ${formatMoney(d.counter_cents)} enviada. Te avisamos cuando responda.` };
  }

  const closed = canRejectProposal(app.status);
  if (closed) return { ok: false, error: closed };
  const note = d.note?.trim() || null;
  const { data: rows, error } = await admin
    .from("campaign_applications")
    .update({ status: "rejected", counter_note: note, decided_by: actorId, decided_at: new Date().toISOString() })
    .eq("id", appId)
    .in("status", ["requested", "countered"])
    .select("id");
  if (error) return { ok: false, error: dbErrorMessage(error) };
  if (!rows?.length) return { ok: false, error: "La propuesta acaba de cambiar. Recarga la página." };
  await logActivity(actorId, `application.rejected_by_${by}`, "campaign", c.id, { application: appId, note });
  // El motivo, si lo hay, llega al creador (#149).
  mailCreator(app.creator_id, () => ({ subject: `Campaña ${c.name}: esta vez no`, text: `Gracias por tu propuesta en «${c.name}». Esta vez no ha salido${note ? `. Motivo: ${note}` : ": han elegido otros perfiles"}. Sigue atento: hay campañas nuevas cada semana.`, cta: { label: "Ver campañas", href: creatorHref } }), `application:${appId}`);
  if (by === "admin") await notifyOrg(c.org_id, `Viralizamos ha rechazado la propuesta de ${who}`, `Viralizamos ha rechazado la propuesta de ${who} en «${c.name}»${note ? `: ${note}` : ""}.`, `${orgHref}?t=propuestas`, { kind: "admin_decision" });
  return { ok: true, info: "Propuesta rechazada." };
}

/**
 * El creador acepta la contraoferta (#138): mismas reglas que la aceptación de la organización (estado de la
 * campaña, plazas, plazo, update condicional, registro) en accept_application, y aviso al equipo.
 */
export async function acceptCounterOffer(creatorId: string, appId: string): Promise<Res> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("accept_application", { p_app: appId, p_actor: creatorId, p_by: "creator", p_expected_cents: null });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const r = data as { price_cents: number; campaign_id: string; org_id: string };
  const [{ data: c }, { data: cr }] = await Promise.all([admin.from("campaigns").select("name").eq("id", r.campaign_id).maybeSingle(), admin.from("creators").select("display_name").eq("user_id", creatorId).maybeSingle()]);
  const who = cr?.display_name ?? "Un creador";
  // La notificación del panel la crea el trigger applications_notify_org; aquí solo el email.
  await notifyOrg(r.org_id, `${who} ha aceptado tu contraoferta`, `${who} ha aceptado tu contraoferta de ${formatMoney(r.price_cents)} por vídeo en «${c?.name ?? "la campaña"}». Ya está dentro y le corre el plazo del primer vídeo.`, `/app/artista/campanas/${r.campaign_id}?t=creadores`, { kind: "counter_accepted", panel: false });
  return { ok: true };
}

/* ---------- Vídeos ---------- */

/**
 * Aprueba, pide cambios o rechaza un vídeo. Aprobar = función approve_video: cobro al creador + cargo a la
 * organización + vídeo aprobado + referido, en una transacción, con el precio de la propuesta aceptada.
 */
export async function reviewVideo(actorId: string, by: "org" | "admin", videoId: string, status: "approved" | "changes_requested" | "rejected", comment?: string): Promise<Res> {
  const admin = createAdminClient();
  const { data: v } = await admin.from("campaign_videos").select("id, campaign_id, creator_id").eq("id", videoId).maybeSingle();
  if (!v) return { ok: false, error: "Vídeo no encontrado." };
  const { data: c } = await admin.from("campaigns").select("name, org_id").eq("id", v.campaign_id).maybeSingle();
  const name = c?.name ?? "la campaña";
  const videosHref = `${siteUrl()}/app/creador/videos`;

  if (status === "approved") {
    const { data, error } = await admin.rpc("approve_video", { p_video: videoId, p_actor: actorId, p_by: by, p_comment: comment || null });
    if (error) return { ok: false, error: dbErrorMessage(error) };
    // Borrador aprobado (#291): el creador ya puede publicarlo y pegar el enlace. Con pay_on = 'publication' el pago
    // llega al verificar la publicación.
    const r = data as { price_cents: number; paid?: boolean; publish_deadline_at?: string | null; budget_cents: number | null; spent_before_cents: number; spent_cents: number; balance_cents: number };
    const paid = r.paid !== false;
    const deadline = r.publish_deadline_at ? new Date(r.publish_deadline_at).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Madrid" }) : null;
    mailCreator(
      v.creator_id,
      () => ({
        subject: `Borrador aprobado · ${name}`,
        text: `Tu vídeo en «${name}» está aprobado.${paid ? ` Tienes ${formatMoney(r.price_cents)} nuevos disponibles en Mi dinero.` : ` Cobrarás ${formatMoney(r.price_cents)} cuando comprobemos la publicación.`} Ahora publícalo en tu red con el sound y los hashtags de la campaña y pega el enlace en Mis vídeos${deadline ? ` antes del ${deadline}` : ""}.${comment ? ` Comentario: ${comment}` : ""}`,
        cta: { label: "Publicar y pegar el enlace", href: videosHref },
      }),
      `video:${videoId}`,
    );
    const left = r.budget_cents != null ? r.budget_cents - r.spent_cents : null;
    if (c && paid) {
      const href = `/app/artista/campanas/${v.campaign_id}?t=videos`;
      // Cada cargo al saldo queda en el panel; si lo aprueba Viralizamos, además por email (#143).
      await notifyOrg(c.org_id, `Cargo de ${formatMoney(r.price_cents)} · vídeo aprobado en ${name}`, `${by === "admin" ? "Viralizamos ha aprobado" : "Se ha aprobado"} un vídeo de «${name}»: ${formatMoney(r.price_cents)} cargados a vuestro saldo (queda ${formatMoney(r.balance_cents)})${left != null ? ` y ${formatMoney(left)} en la bolsa` : ""}.`, href, { kind: "charge", email: by === "admin" });
    }
    if (c) {
      const crossed = budgetThresholdCrossed(r.budget_cents, r.spent_before_cents, r.spent_cents);
      if (crossed) {
        await notifyOrg(c.org_id, crossed === 100 ? `Bolsa agotada en ${name}` : `Bolsa al 80 % en ${name}`, crossed === 100 ? `La bolsa de «${name}» se ha agotado: no se podrán aprobar más vídeos hasta que la amplíes.` : `Ya se ha gastado el 80 % de la bolsa de «${name}» (quedan ${formatMoney(left)}). Si quieres seguir aprobando vídeos, amplíala desde la campaña.`, `/app/artista/campanas/${v.campaign_id}`, { kind: "budget", onlyOwners: true });
      }
    }
    return {
      ok: true,
      info: paid
        ? `Cargo a la bolsa: ${formatMoney(r.price_cents)} · recibe el creador: ${formatMoney(r.price_cents)}${left != null ? ` · quedan ${formatMoney(left)} en la bolsa` : ""}. Ahora tiene que publicarlo y pegar el enlace.`
        : `Aprobado. ${formatMoney(r.price_cents)} quedan comprometidos en la bolsa y se pagan al verificar la publicación.`,
    };
  }

  const { error } = await admin.rpc("decide_video", { p_video: videoId, p_actor: actorId, p_by: by, p_status: status, p_comment: comment || null });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  mailCreator(
    v.creator_id,
    () =>
      status === "changes_requested"
        ? { subject: `Cambios en tu vídeo · ${name}`, text: `Piden cambios en tu vídeo de «${name}»${comment ? `: ${comment}` : ""}. Súbelo de nuevo desde Mis vídeos cuando lo tengas.`, cta: { label: "Mis vídeos", href: videosHref } }
        : { subject: `Vídeo no aprobado · ${name}`, text: `No han aprobado tu vídeo de «${name}»${comment ? `: ${comment}` : ""}. Puedes grabar otro distinto y subirlo.`, cta: { label: "Mis vídeos", href: videosHref } },
    `video:${videoId}`,
  );
  return { ok: true, info: status === "changes_requested" ? "Cambios pedidos: se lo hemos enviado al creador." : "Vídeo rechazado: se lo hemos enviado al creador." };
}

/** La organización anula una aprobación hecha por error (#142): 48 h y si el creador no ha pedido el cobro. */
export async function reverseVideoApproval(actorId: string, videoId: string, reason: string): Promise<Res> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("org_reverse_video", { p_video: videoId, p_actor: actorId, p_reason: reason, p_window_hours: 48 });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const r = data as { creator_id: string; campaign_id: string; charge_reversed_cents: number; amount_cents: number };
  const { data: c } = await admin.from("campaigns").select("name").eq("id", r.campaign_id).maybeSingle();
  mailCreator(r.creator_id, () => ({ subject: `Aprobación anulada · ${c?.name ?? "campaña"}`, text: `La organización ha anulado la aprobación de tu vídeo en «${c?.name ?? "la campaña"}» y se ha retirado de tu saldo (${formatMoney(r.amount_cents)}). Motivo: ${reason}. Si no estás de acuerdo, escríbenos.`, cta: { label: "Ver mi dinero", href: `${siteUrl()}/app/creador/dinero` } }), `video:${videoId}`);
  mailAdmins("aprobación anulada", { name: "Panel de la organización", email: "noreply@viralizamos.es" }, `Vídeo ${videoId} de «${c?.name ?? r.campaign_id}»: aprobación anulada por la organización (${formatMoney(r.amount_cents)}). Motivo: ${reason}`);
  return { ok: true, info: `Aprobación anulada: ${formatMoney(r.charge_reversed_cents)} vuelven a la bolsa y a tu saldo.` };
}

/* ---------- Dinero de la organización ---------- */

/** Saldo de una organización = suma de todos sus movimientos (calculada en SQL, sin tope de filas). */
export async function orgBalance(orgId: string): Promise<number> {
  const { data, error } = await createAdminClient().rpc("org_balance", { p_org: orgId });
  if (error) {
    reportError("org_balance", error, { orgId });
    return 0;
  }
  return Number(data ?? 0);
}

/** Saldo libre = saldo − lo que aún pueden gastar las campañas abiertas con bolsa. */
export async function orgFreeBalance(orgId: string): Promise<number> {
  const { data, error } = await createAdminClient().rpc("org_free_balance", { p_org: orgId });
  if (error) reportError("org_free_balance", error, { orgId });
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

/**
 * Ampliar la bolsa (#48): con saldo libre se aplica al momento; si no llega, queda pendiente del próximo
 * ingreso (se aplica sola al registrarlo) y se avisa a Viralizamos.
 */
export async function extendCampaignBudget(actor: { id: string; name: string; email: string }, campaignId: string, cents: number, note?: string): Promise<Res & { applied?: boolean }> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("extend_campaign_budget", { p_campaign: campaignId, p_cents: cents, p_actor: actor.id, p_note: note || null });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const r = data as { applied: boolean; budget_cents: number; free_cents: number; missing_cents?: number };
  const { data: c } = await admin.from("campaigns").select("name, org_id").eq("id", campaignId).maybeSingle();
  if (r.applied) {
    if (c) await notifyOrg(c.org_id, `Bolsa ampliada en ${c.name}`, `${actor.name} ha ampliado la bolsa de «${c.name}» en ${formatMoney(cents)} (ahora ${formatMoney(r.budget_cents)}).`, `/app/artista/campanas/${campaignId}`, { kind: "budget_extended", email: false });
    return { ok: true, applied: true, info: `Bolsa ampliada en ${formatMoney(cents)}: ahora es de ${formatMoney(r.budget_cents)}. Saldo libre restante: ${formatMoney(r.free_cents)}.` };
  }
  mailAdmins("ampliar bolsa", { name: actor.name, email: actor.email }, `«${c?.name ?? campaignId}»: piden ampliar la bolsa en ${formatMoney(cents)}. Falta saldo libre: ${formatMoney(r.missing_cents ?? cents)}. Se aplicará sola al registrar el ingreso.${note ? `\n\n${note}` : ""}`);
  return { ok: true, applied: false, info: `No hay saldo libre suficiente (faltan ${formatMoney(r.missing_cents ?? cents)}). La ampliación queda pendiente y se aplicará sola en cuanto registremos tu ingreso; ya hemos avisado a Viralizamos.` };
}

/* ---------- Campaña: pausa y cierre ---------- */

/** Pausar o reanudar (#145): aviso a los creadores dentro y a Viralizamos. */
export async function setCampaignPause(actor: { id: string; name: string; email: string }, by: "org" | "admin", campaignId: string, pause: boolean): Promise<Res> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("set_campaign_pause", { p_campaign: campaignId, p_actor: actor.id, p_by: by, p_pause: pause });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const r = data as { status: string; creators: string[] };
  const { data: c } = await admin.from("campaigns").select("name").eq("id", campaignId).maybeSingle();
  const name = c?.name ?? "la campaña";
  for (const id of r.creators ?? []) {
    mailCreator(id, () => (pause ? { subject: `Campaña en pausa · ${name}`, text: `«${name}» está en pausa: de momento no se pueden subir ni aprobar vídeos. Te avisaremos cuando se reanude; tus vídeos aprobados siguen pagados.`, cta: { label: "Ver campañas", href: `${siteUrl()}/app/creador/campanas` } } : { subject: `Campaña reanudada · ${name}`, text: `«${name}» vuelve a estar en marcha: ya puedes subir tus vídeos.`, cta: { label: "Mis vídeos", href: `${siteUrl()}/app/creador/videos` } }), `campaign:${campaignId}`);
  }
  mailAdmins(pause ? "campaña pausada" : "campaña reanudada", { name: actor.name, email: actor.email }, `«${name}» ${pause ? "pausada" : "reanudada"} por la organización.`);
  return { ok: true, info: pause ? `Campaña pausada. Avisamos a ${r.creators?.length ?? 0} creador(es) dentro y a Viralizamos.` : "Campaña reanudada. Los creadores ya pueden volver a subir vídeos." };
}

/** Cancelar con motivo (#47): cierra propuestas, participaciones y vídeos pendientes y avisa a cada creador. */
export async function closeCampaign(actor: { id: string; name: string; email: string }, by: "org" | "admin", campaignId: string, reason: string): Promise<Res> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("close_campaign", { p_campaign: campaignId, p_actor: actor.id, p_by: by, p_reason: reason });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const r = data as { creators: string[]; from: string };
  const { data: c } = await admin.from("campaigns").select("name").eq("id", campaignId).maybeSingle();
  const name = c?.name ?? "la campaña";
  for (const id of r.creators ?? []) {
    mailCreator(id, () => ({ subject: `Campaña cancelada · ${name}`, text: `La campaña «${name}» se ha cancelado. Motivo: ${reason}. Tus vídeos ya aprobados siguen pagados; los pendientes se han cerrado.`, cta: { label: "Ver campañas", href: `${siteUrl()}/app/creador/campanas` } }), `campaign:${campaignId}`);
  }
  mailAdmins("campaña cancelada", { name: actor.name, email: actor.email }, `«${name}» cancelada por la organización. Motivo: ${reason}. Creadores avisados: ${r.creators?.length ?? 0}.`);
  return { ok: true, info: `Campaña cancelada. Hemos avisado a ${r.creators?.length ?? 0} creador(es) y a Viralizamos.` };
}

/* ---------- Creadores dentro ---------- */

/** Da de baja a un creador que está dentro (org o admin) con motivo; sus vídeos pendientes se rechazan (#45). */
export async function removeCreatorFromCampaign(actorId: string, by: "org" | "admin", appId: string, reason: string): Promise<Res> {
  const admin = createAdminClient();
  const { data: app } = await admin.from("campaign_applications").select("id, campaign_id, creator_id, status").eq("id", appId).maybeSingle();
  if (!app) return { ok: false, error: "No encontrado." };
  if (app.status !== "accepted") return { ok: false, error: app.status === "removed" ? "Ya está dado de baja." : "Solo se puede dar de baja a creadores que están dentro." };
  const { data: c } = await admin.from("campaigns").select("id, name, org_id").eq("id", app.campaign_id).maybeSingle();
  const { data: rows, error } = await admin.from("campaign_applications").update({ status: "removed", counter_note: reason, decided_by: actorId, decided_at: new Date().toISOString() }).eq("id", appId).eq("status", "accepted").select("id");
  if (error) return { ok: false, error: dbErrorMessage(error) };
  if (!rows?.length) return { ok: false, error: "Su situación acaba de cambiar. Recarga la página." };
  const { error: vErr } = await admin.from("campaign_videos").update({ status: "rejected", org_comment: `Baja de la campaña: ${reason}` }).eq("application_id", appId).in("status", ["submitted", "changes_requested"]);
  if (vErr) reportError("baja: rechazar vídeos pendientes", vErr, { appId });
  await logActivity(actorId, `application.removed_by_${by}`, "campaign", app.campaign_id, { application: appId, reason });
  if (c) {
    mailCreator(app.creator_id, () => ({ subject: `Baja en la campaña ${c.name}`, text: `Te han dado de baja de «${c.name}». Motivo: ${reason}. Los vídeos ya aprobados se mantienen pagados.`, cta: { label: "Ver campañas", href: `${siteUrl()}/app/creador/campanas` } }), `application:${appId}`);
    if (by === "admin") await notifyOrg(c.org_id, `Viralizamos ha dado de baja a un creador en ${c.name}`, `Viralizamos ha dado de baja a un creador de «${c.name}». Motivo: ${reason}.`, `/app/artista/campanas/${c.id}?t=creadores`, { kind: "admin_decision" });
  }
  return { ok: true, info: "Creador dado de baja. Sus vídeos pendientes se han cerrado." };
}

/**
 * Aviso o penalización a un creador. La penalización (solo admin) resta dinero con motivo, en la misma transacción.
 * Los avisos cuentan 90 días; los admins reciben un solo email al cruzar el umbral de 3 (#40).
 */
export async function issueStrike(actorId: string, by: "org" | "admin", input: { creator_id: string; campaign_id?: string | null; kind: "warning" | "penalty"; reason: string; amount_cents?: number }): Promise<Res & { count?: number }> {
  const admin = createAdminClient();
  if (input.kind === "penalty" && by !== "admin") return { ok: false, error: "Las penalizaciones económicas solo las pone Viralizamos; tú puedes dar un aviso." };
  const cents = input.kind === "penalty" ? Math.abs(input.amount_cents ?? 0) : null;
  const { data, error } = await admin.rpc("issue_strike", { p_creator: input.creator_id, p_campaign: input.campaign_id ?? null, p_kind: input.kind, p_reason: input.reason, p_cents: cents, p_actor: actorId, p_by: by });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const { count, threshold_crossed } = data as { count: number; threshold_crossed?: boolean };
  mailCreator(
    input.creator_id,
    () =>
      input.kind === "warning"
        ? { subject: `Aviso en Viralizamos (${count} de 3)`, text: `Has recibido un aviso: ${input.reason}. Con 3 avisos en 90 días revisamos tu cuenta y podemos suspenderla. Cumple los plazos y el brief para evitarlo.`, cta: { label: "Ver mi cuenta", href: `${siteUrl()}/app/creador/cuenta` } }
        : { subject: "Penalización aplicada", text: `Se ha aplicado una penalización de ${formatMoney(cents ?? 0)} en tu saldo. Motivo: ${input.reason}.`, cta: { label: "Ver mi cuenta", href: `${siteUrl()}/app/creador/cuenta` } },
    `creator:${input.creator_id}`,
  );
  if (threshold_crossed) {
    const { data: cr } = await admin.from("creators").select("display_name").eq("user_id", input.creator_id).maybeSingle();
    mailAdmins("3 avisos", { name: "Sistema", email: "noreply@viralizamos.es" }, `${cr?.display_name ?? "El creador"} (${input.creator_id}) acumula ${count} avisos en 90 días. Revisa su ficha y decide si suspenderlo.`);
  }
  return { ok: true, count };
}
