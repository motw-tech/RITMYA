import "server-only";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminRecipients, contactNotificationMail, mailDone, sendEmail, simpleMail, type Mail } from "@/lib/email";
import { campaignLeftNet, orgBalanceShown, orgFreeShown, creatorNetCents, creatorShareCents, deliveryLabel, toOrgGross, toOrgPrice } from "@/lib/economics";
import { formatMoney } from "@/lib/pricing";
import { siteUrl } from "@/lib/env";
import { dbErrorMessage, logActivity, reportError } from "@/lib/db";
import { campaignServicePct, campaignServicePcts } from "@/lib/campaign-service";
import { fetchAll } from "@/lib/paginate";
import { addDaysYmd, formatDateEs } from "@/lib/dates";
import { maxCampaignEnd } from "@/lib/campaign-form";
import { budgetThresholdCrossed, canCounterProposal, canRejectProposal, counterOfferProblem } from "@/lib/campaign-rules";
import { deliverableEmail, notifyOrg, userContact } from "@/lib/notify";
import { sendOnce } from "@/lib/cron/run";
import type { CollabDeadline } from "@/lib/cron/collab-deadlines";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { autoApproveSkipped, autoApproveWarns } from "@/lib/campaign-flow-limits";
import { addCreatorNotice, pushCreatorNotice } from "@/lib/creator-notices";
import { MIN_PRICE_CENTS } from "@/lib/cpm-tiers";
import { todayMadrid } from "@/lib/creator/rules";
import { RITMYA_REVIEWS, RITMYA_SELECTS } from "@/lib/campaign-services";
import type { CampaignBudget, OrgMoneySummary } from "@/lib/database.types";

/** « (recibirás 90 €)» para los correos al creador, si su propuesta tiene comisión (11/11/2026). */
function feeNote(priceCents: number | null | undefined, markupPct: number | null | undefined, feePct: number | null | undefined): string {
  if (priceCents == null || !(Number(feePct) > 0)) return "";
  return ` (recibirás ${formatMoney(creatorNetCents(priceCents, markupPct, feePct))})`;
}

/**
 * Lógica compartida de campañas (la usan el admin, el equipo de la organización y el creador):
 * negociación de precio por vídeo, revisión de vídeos con cobro automático, pausa, cierre y bolsa.
 * Todo lo que mueve dinero o cambia estados con carreras posibles va por funciones RPC transaccionales
 * (supabase/migrations/*_rpc_dinero.sql y *_panel_artista.sql); aquí quedan los avisos, que se envían
 * después de responder (after), en paralelo y con los fallos registrados (#156).
 */

type Res = { ok: boolean; error?: string; info?: string; hint?: string };

/** «12/11/26, 23:59» en hora de Madrid (plazos en los correos). */
const madridDateTime = (iso: string) => new Date(iso).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Madrid" });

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

// Contacto del creador y avisos al equipo de la organización: una sola implementación en src/lib/notify.ts (#190).
const creatorContact = userContact;
export { notifyOrg };

/** Correo a un creador (busca su email al enviar, fuera del camino de la respuesta). */
function mailCreator(creatorId: string, build: (name: string | null) => { subject: string; text: string; cta: { label: string; href: string } }, context: string) {
  after(async () => {
    const { email, name } = await creatorContact(creatorId);
    const m = build(name);
    // También en su panel (Avisos, 19/11/2026), tenga o no email.
    await addCreatorNotice(creatorId, { title: m.subject, body: m.text, href: m.cta.href });
    // Sin email no hay correo que lleve el push: se manda aparte.
    if (!email) return pushCreatorNotice(creatorId, { title: m.subject, body: m.text, href: m.cta.href });
    const r = await sendEmail(simpleMail(email, m.subject, m.text, m.cta));
    if (!r.ok && !r.skipped) await logActivity(null, "email.failed", "email", context, { failed: [{ to: email, subject: m.subject, error: r.error }] });
  });
}

/** Aviso a los admins de Ritmya (contacto interno). */
export function mailAdmins(kind: string, from: { name: string; email: string }, message: string, href?: string) {
  after(async () => {
    const admins = await adminRecipients();
    if (admins.length) deliver([contactNotificationMail(admins, { name: from.name, email: from.email, kind, message }, href)], `admins:${kind}`);
  });
}

/**
 * % de servicio de la organización. La organización ve sus importes en bruto, con ese % dentro (reunión del
 * 06/11/2026): sus avisos y los mensajes de sus acciones también. Si no se puede leer, 0 (se ven en neto) y se registra.
 */
export async function orgServicePct(orgId: string): Promise<number> {
  const { data, error } = await createAdminClient().from("organizations").select("service_pct").eq("id", orgId).maybeSingle();
  if (error || !data) {
    reportError("orgServicePct", error ?? new Error("Organización no encontrada"), { orgId });
    return 0;
  }
  return Number(data.service_pct) || 0;
}

/**
 * Saldo de una organización como lo ve el artista (AD10): la suma de lo que enseña cada movimiento y el % con que se
 * ingresó (orgBalanceShown), no el saldo neto pasado a bruto con el % que tenga hoy la organización. Lanza si falla.
 */
export async function orgBalanceView(orgId: string): Promise<{ balance: number; paidInPct: number }> {
  const admin = createAdminClient();
  const txs = await fetchAll((from, to) => admin.from("org_transactions").select("id, kind, amount_cents, reversal_of, campaign_id").eq("org_id", orgId).order("id").range(from, to));
  const campaignIds = [...new Set(txs.flatMap((t) => (t.campaign_id ? [t.campaign_id] : [])))].map((id) => ({ id }));
  const pct = await orgServicePct(orgId);
  const pcts = await campaignServicePcts(campaignIds, () => pct);
  return orgBalanceShown(txs, (id) => pcts.get(id), pct);
}

/**
 * Saldo libre de la organización como lo ve el artista, con cada reserva pasada a bruto con el % de su campaña
 * (DIN-01 de Codex). Es lo que enseñan «Libre para campañas nuevas» (Saldo y facturas) y «Saldo libre» (crear y editar
 * campaña), así que las dos pantallas dan la misma cifra. Si el desglose por campaña no se puede leer (p. ej., la
 * migración aún no está en producción), como antes: todo lo reservado con el % del saldo ingresado, y `exact` = false
 * para que la pantalla diga que es aproximado (DIN-03 de la auditoría final).
 */
export async function orgFreeShownCents(orgId: string, known?: { view?: { balance: number; paidInPct: number }; balanceNet?: number; freeNet?: number }): Promise<{ free: number; balance: number; paidInPct: number; exact: boolean }> {
  const admin = createAdminClient();
  const [view, reservedRes] = await Promise.all([known?.view ?? orgBalanceView(orgId), admin.rpc("org_reserved_by_campaign", { p_org: orgId })]);
  if (!reservedRes.error && reservedRes.data) {
    const rows = reservedRes.data.map((r) => ({ campaign_id: r.campaign_id, reserved_cents: Number(r.reserved_cents) }));
    const pct = await orgServicePct(orgId);
    const pcts = await campaignServicePcts(rows.filter((r) => r.reserved_cents > 0).map((r) => ({ id: r.campaign_id })), () => pct);
    return { free: orgFreeShown(view.balance, rows, (id) => pcts.get(id), view.paidInPct), balance: view.balance, paidInPct: view.paidInPct, exact: true };
  }
  reportError("org_reserved_by_campaign", reservedRes.error, { orgId });
  const [balanceNet, freeNet] = await Promise.all([
    known?.balanceNet ?? orgMoneySummary(orgId).then((m) => m.balance_cents),
    known?.freeNet ?? orgFreeBalance(orgId),
  ]);
  return { free: view.balance - toOrgGross(balanceNet - freeNet, view.paidInPct), balance: view.balance, paidInPct: view.paidInPct, exact: false };
}

/**
 * Saldo, saldo libre y crédito como los ve la organización (avisos y mensajes): en bruto con el % con que se ingresó su
 * saldo (AD10), no con el % que tenga hoy. Si no se puede calcular, con el de la organización.
 */
export async function orgMoney(orgId: string): Promise<(cents: number | null | undefined) => string> {
  const pct = await orgBalanceView(orgId).then((v) => v.paidInPct).catch(() => orgServicePct(orgId));
  return (cents) => formatMoney(toOrgGross(cents, pct));
}

/**
 * % de servicio de una campaña para los textos (avisos y mensajes, después de guardar): el suyo, fijado al crearla
 * (05/12/2026); sin dato, el de su organización. Si la lectura falla, el de la organización: solo cambia una cifra del
 * texto. Para convertir importes, campaignServicePct (que lanza: L-D3).
 */
function campaignPct(campaignId: string, orgId: string): Promise<number> {
  return campaignServicePct(campaignId, () => orgServicePct(orgId)).catch(() => orgServicePct(orgId));
}

/**
 * Importes de una campaña (bolsa, precios por vídeo, cargos) como los ve la organización: con el % de la campaña dentro
 * (100 € → 125 € con un 20 %), lo mismo que se le descuenta. El saldo, con orgMoney. docs/precios-y-comisiones.md
 */
export async function campaignMoney(campaignId: string, orgId: string): Promise<(cents: number | null | undefined) => string> {
  const pct = await campaignPct(campaignId, orgId);
  return (cents) => formatMoney(toOrgGross(cents, pct));
}

/**
 * «Quedan X» de una campaña como lo ve la organización: la misma cifra que la barra (campaignBar), que solo baja al
 * aprobar. Se lee aquí de campaign_budget: antes se calculaba con lo libre (`free_cents`), que también descuenta lo
 * comprometido (aceptados sin vídeo, vídeos en revisión, bonus reservados), y el aviso decía menos que la barra
 * (auditoría post-Joan). El argumento ya no se usa: queda por compatibilidad con los avisos que lo pasan.
 */
export async function orgLeftMoney(campaignId: string): Promise<(ignored?: number | null) => string> {
  const admin = createAdminClient();
  const { data: c } = await admin.from("campaigns").select("org_id, budget_cents").eq("id", campaignId).maybeSingle();
  if (!c || c.budget_cents == null) return (cents) => formatMoney(cents ?? 0);
  const [pct, budget] = await Promise.all([campaignPct(campaignId, c.org_id), campaignBudget(campaignId).catch(() => null)]);
  const left = budget ? campaignLeftNet(budget) : null;
  return (cents) => formatMoney(left != null ? toOrgGross(left, pct) : (cents ?? 0));
}

/* ---------- Propuestas ---------- */

/** `shown_cents` (organización): la contraoferta tal como la escribió, en bruto; `counter_cents` va en neto. */
export type Decision = { action: "accept" } | { action: "counter"; counter_cents: number; shown_cents?: number; note?: string } | { action: "reject"; note?: string };

/**
 * Acepta, contraoferta o rechaza la propuesta de un creador. `by` = "org" | "admin".
 * `expectedCents`: el precio que vio quien decide; si la propuesta cambió desde entonces, falla (#136). La organización
 * lo ve (y lo manda) en bruto, con su % de servicio dentro: se compara con lo guardado pasado a bruto.
 */
export async function decideApplication(actorId: string, by: "org" | "admin", appId: string, d: Decision, expectedCents?: number | null): Promise<Res> {
  const admin = createAdminClient();
  const { data: app } = await admin.from("campaign_applications").select("id, campaign_id, creator_id, platform, format, status, proposed_cents, counter_cents, markup_pct, creator_fee_pct, band_min_cents, band_max_cents").eq("id", appId).maybeSingle();
  if (!app) return { ok: false, error: "Propuesta no encontrada." };
  const { data: c } = await admin.from("campaigns").select("id, name, org_id, status, end_date, cpm_eur, selection_mode, suggested_max_cents, kind, formats, content_type").eq("id", app.campaign_id).maybeSingle();
  if (!c) return { ok: false, error: "Campaña no encontrada." };
  // «Elegid los creadores por mí» (reunión del 06/11/2026): las propuestas las decide Ritmya (aceptar lo vuelve a
  // comprobar accept_application; contraofertas y rechazos solo pasan por aquí).
  if (by === "org" && c.selection_mode === "ritmya") return { ok: false, error: RITMYA_SELECTS };
  // Contraoferta siempre (11/11/2026), también en las campañas con CPM.
  const creatorHref = `${siteUrl()}/app/creador/campanas`;
  const orgHref = `/app/artista/campanas/${c.id}`;
  const { data: cr } = by === "admin" ? await admin.from("creators").select("display_name").eq("user_id", app.creator_id).maybeSingle() : { data: null };
  const who = cr?.display_name ?? "un creador";
  // Importes para la organización (avisos y, si decide ella, el mensaje de vuelta) en bruto, con el % de la campaña. Con
  // él se compara el precio que vio quien decide: si no se puede leer, no se decide (L-D3).
  let pct: number;
  try {
    pct = await campaignServicePct(c.id, () => orgServicePct(c.org_id));
  } catch {
    return { ok: false, error: "No se han podido leer los datos de la campaña. Inténtalo de nuevo." };
  }
  // Son precios por vídeo: el del creador ÷ (1 − % de servicio) (docs/precios-y-comisiones.md).
  const orgFmt = (cents: number | null | undefined) => formatMoney(toOrgPrice(cents, pct));
  // El admin ve y escribe los precios como el artista (13/11/2026): con su % de servicio dentro.
  const fmt = by === "org" || by === "admin" ? orgFmt : formatMoney;
  const view = (cents: number | null) => (by === "org" || by === "admin" ? toOrgPrice(cents, pct) : cents);
  // Rango del creador guardado al proponer (A2 de la auditoría de Joan, 06/12/2026): con block_below_range, la
  // contraoferta no baja de su mínimo; por encima de su máximo, nunca. Las propuestas anteriores no lo tienen (1 €).
  const flow = await getCampaignFlow();
  const floorNet = flow.block_below_range && app.band_min_cents != null ? Math.max(MIN_PRICE_CENTS, app.band_min_cents) : MIN_PRICE_CENTS;
  // Suelo de la contraoferta dicho en lo que escribe quien decide: la organización y el admin, en bruto y con céntimos
  // (L-D2: 10 € para el creador con un 20 % son 12,50 €, no 13 €).
  const counterFloorError = () => {
    const shown = by === "org" || by === "admin" ? toOrgPrice(floorNet, pct) : floorNet;
    return floorNet > MIN_PRICE_CENTS ? `La contraoferta no puede bajar del mínimo de este creador: ${formatMoney(shown)} por vídeo.` : `La contraoferta tiene que ser de al menos ${formatMoney(shown)} por vídeo.`;
  };
  const counterCeilError = () => `La contraoferta no puede pasar del máximo de este creador: ${fmt(app.band_max_cents)} por vídeo.`;
  let expected = expectedCents ?? null;
  if (by === "org" && expected != null) {
    if (view(app.proposed_cents) !== expected) return { ok: false, error: "La propuesta ha cambiado. Recarga la página." };
    expected = app.proposed_cents;
  }

  if (d.action === "accept") {
    // Precio, max_creators, plazo y activación de la campaña, en una transacción con la campaña bloqueada.
    const { data, error } = await admin.rpc("accept_application", { p_app: appId, p_actor: actorId, p_by: by, p_expected_cents: expected });
    if (error) {
      // El máximo por vídeo de accept_application va en neto: a la organización (y al admin, que ve como ella), en bruto.
      if (error.hint === "above_campaign_max" && c.suggested_max_cents != null) return { ok: false, error: `Esta campaña paga como mucho ${fmt(c.suggested_max_cents)} por vídeo y este precio lo supera.` };
      // Fuera del rango que tenía el creador al proponer (A2): el mensaje de la base de datos va en neto.
      if (error.hint === "above_creator_max" && app.band_max_cents != null) return { ok: false, error: `Este precio pasa del máximo de este creador (${fmt(app.band_max_cents)} por vídeo).` };
      if (error.hint === "below_creator_min" && app.band_min_cents != null) return { ok: false, error: `Este precio está por debajo del mínimo de este creador (${fmt(app.band_min_cents)} por vídeo).` };
      // Los demás mensajes de accept_application llevan precios en neto: a la organización, sin cifras.
      if (by === "org" && error.hint === "sin_bolsa") return { ok: false, error: "Su precio ya no cabe en lo que queda libre del presupuesto. Amplía el presupuesto o haz una contraoferta más baja." };
      if (by === "org" && error.hint === "changed") return { ok: false, error: "La propuesta ha cambiado. Recarga la página." };
      return { ok: false, error: dbErrorMessage(error) };
    }
    const r = data as { price_cents: number; delivery_days: number; deadline_at: string; deadline_capped?: boolean };
    // Con la fecha de fin antes del plazo normal, el plazo es el fin de la campaña.
    const term = r.deadline_capped ? `hasta el ${madridDateTime(r.deadline_at)} (fin de la campaña)` : deliveryLabel(r.delivery_days);
    // Ritmya acepta en nombre del creador la contraoferta que tenía pendiente (auditoría 14/11/2026).
    const counter = app.status === "countered";
    mailCreator(app.creator_id, () => ({ subject: `¡Estás dentro! ${c.name}`, text: `${counter ? "Ritmya ha aceptado en tu nombre la contraoferta" : "Han aceptado tu propuesta"} de ${formatMoney(creatorShareCents(r.price_cents, app.markup_pct))} por vídeo en «${c.name}»${feeNote(r.price_cents, app.markup_pct, app.creator_fee_pct)}. Tienes ${term} para publicar tu vídeo y pegar el enlace en Mis campañas → Pendientes de publicar.`, cta: { label: "Mis campañas", href: `${siteUrl()}/app/creador/mis-campanas?apartado=pendientes` } }), `application:${appId}`);
    if (by === "admin") await notifyOrg(c.org_id, `Ritmya ha aceptado a ${who} en ${c.name}`, `Ritmya ha aceptado a ${who} en «${c.name}» a ${orgFmt(r.price_cents)} por vídeo${counter ? " (la contraoferta, en nombre del creador)" : ""}.`, `${orgHref}?t=creadores`, { kind: "admin_decision" });
    return { ok: true, info: `Aceptado a ${fmt(r.price_cents)} por vídeo. Tiene ${term} para subir su vídeo.` };
  }

  if (expected != null && app.proposed_cents !== expected) return { ok: false, error: "La propuesta ha cambiado. Recarga la página." };

  if (d.action === "counter") {
    const closed = canCounterProposal(app.status, c.status, c.end_date, todayMadrid());
    if (closed) return { ok: false, error: closed };
    const budget = await campaignBudget(c.id).catch(() => null);
    if (!budget) return { ok: false, error: "No se ha podido comprobar el presupuesto de la campaña. Inténtalo de nuevo." };
    // La organización escribe y ve en bruto: se comprueba en bruto (euros enteros, igual que lo que pide, cabe en la bolsa).
    const problem = counterOfferProblem(d.shown_cents ?? d.counter_cents, view(app.proposed_cents), view(budget.free_cents));
    if (problem) return { ok: false, error: problem };
    // Máximo por vídeo de la campaña (lo que cobra el creador): tampoco una contraoferta lo pasa (accept_application lo
    // vuelve a comprobar).
    if (c.suggested_max_cents != null && creatorShareCents(d.counter_cents, app.markup_pct) > c.suggested_max_cents) {
      return { ok: false, error: `Esta campaña paga como mucho ${fmt(c.suggested_max_cents)} por vídeo: baja la contraoferta.` };
    }
    // Suelo: el mínimo del rango guardado (o 1 €); techo: su máximo. El mínimo guardado ya tiene en cuenta el máximo por
    // vídeo de la campaña (si este queda por debajo, el suelo baja con él). La base de datos lo vuelve a comprobar con
    // campaign_applications_counter_floor.
    if (creatorShareCents(d.counter_cents, app.markup_pct) < floorNet) {
      return { ok: false, error: counterFloorError() };
    }
    if (app.band_max_cents != null && creatorShareCents(d.counter_cents, app.markup_pct) > app.band_max_cents) {
      return { ok: false, error: counterCeilError() };
    }
    // Update condicionado al estado y al precio que hemos leído: si otra persona ya decidió o el creador cambió su precio, no se pisa.
    let q = admin
      .from("campaign_applications")
      .update({ status: "countered", counter_cents: d.counter_cents, counter_note: d.note || null, decided_by: actorId, decided_at: new Date().toISOString() })
      .eq("id", appId)
      .in("status", ["requested", "countered"]);
    q = app.proposed_cents == null ? q.is("proposed_cents", null) : q.eq("proposed_cents", app.proposed_cents);
    const { data: rows, error } = await q.select("id");
    // El suelo de la base de datos lleva el mínimo en neto: a quien decide, sin cifras.
    if (error?.hint === "below_creator_min") return { ok: false, error: counterFloorError() };
    if (error?.hint === "above_creator_max") return { ok: false, error: counterCeilError() };
    if (error) return { ok: false, error: dbErrorMessage(error) };
    if (!rows?.length) return { ok: false, error: "La propuesta acaba de cambiar. Recarga la página." };
    await logActivity(actorId, `application.countered_by_${by}`, "campaign", c.id, { application: appId, counter: d.counter_cents });
    mailCreator(app.creator_id, () => ({ subject: `Contraoferta en ${c.name}`, text: `Te proponen ${formatMoney(creatorShareCents(d.counter_cents, app.markup_pct))} por vídeo en «${c.name}»${feeNote(d.counter_cents, app.markup_pct, app.creator_fee_pct)}${d.note ? `. Nota: ${d.note}` : ""}. Entra para aceptarla o retirarte de la campaña.`, cta: { label: "Responder", href: creatorHref } }), `application:${appId}`);
    if (by === "admin") await notifyOrg(c.org_id, `Ritmya ha hecho una contraoferta a ${who}`, `Ritmya ha ofrecido ${orgFmt(d.counter_cents)} por vídeo a ${who} en «${c.name}».`, `${orgHref}?t=propuestas`, { kind: "admin_decision" });
    return { ok: true, info: `Contraoferta de ${fmt(d.counter_cents)} enviada. Te avisamos cuando responda.` };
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
  if (by === "admin") await notifyOrg(c.org_id, `Ritmya ha rechazado la propuesta de ${who}`, `Ritmya ha rechazado la propuesta de ${who} en «${c.name}»${note ? `: ${note}` : ""}.`, `${orgHref}?t=propuestas`, { kind: "admin_decision" });
  return { ok: true, info: "Propuesta rechazada." };
}

/**
 * El creador acepta la contraoferta que ha visto (#138, #36): accept_counter comprueba bajo bloqueo que no ha
 * cambiado, el perfil, la cuenta vinculada y la disponibilidad, y acepta con las mismas reglas que la organización
 * (accept_application). Confirmación al creador y aviso por email al equipo (la notificación del panel la crea el
 * trigger applications_notify_org).
 */
export async function acceptCounterOffer(creatorId: string, campaignId: string, expectedCents: number): Promise<Res & { price_cents?: number }> {
  const admin = createAdminClient();
  // El creador ve su parte de la contraoferta (sin el sobreprecio de Ritmya): se comprueba con lo guardado y a
  // accept_counter se le pasa el importe guardado, que es lo que paga la bolsa.
  const { data: own } = await admin.from("campaign_applications").select("counter_cents, markup_pct, creator_fee_pct").eq("campaign_id", campaignId).eq("creator_id", creatorId).maybeSingle();
  if (!own?.counter_cents || creatorShareCents(own.counter_cents, own.markup_pct) !== expectedCents) return { ok: false, error: "La contraoferta ha cambiado. Recarga la página." };
  const { data, error } = await admin.rpc("accept_counter", { p_creator: creatorId, p_campaign: campaignId, p_expected_cents: own.counter_cents });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const r = data as { price_cents: number; delivery_days: number; deadline_at: string; deadline_capped?: boolean };
  const term = r.deadline_capped ? `hasta el ${madridDateTime(r.deadline_at)} (fin de la campaña)` : deliveryLabel(r.delivery_days);
  const [{ data: c }, { data: cr }] = await Promise.all([admin.from("campaigns").select("name, org_id").eq("id", campaignId).maybeSingle(), admin.from("creators").select("display_name").eq("user_id", creatorId).maybeSingle()]);
  const who = cr?.display_name ?? "Un creador";
  const name = c?.name ?? "la campaña";
  mailCreator(creatorId, () => ({ subject: `¡Estás dentro! ${name}`, text: `Has aceptado ${formatMoney(creatorShareCents(r.price_cents, own.markup_pct))} por vídeo en «${name}»${feeNote(r.price_cents, own.markup_pct, own.creator_fee_pct)}. Tienes ${term} para publicar tu vídeo y pegar el enlace en la campaña.`, cta: { label: "Ver la campaña", href: `${siteUrl()}/app/creador/campanas/${campaignId}` } }), `campaign:${campaignId}`);
  if (c) await notifyOrg(c.org_id, `${who} ha aceptado tu contraoferta`, `${who} ha aceptado tu contraoferta de ${(await campaignMoney(campaignId, c.org_id))(r.price_cents)} por vídeo en «${name}». Ya está dentro y le corre el plazo para entregar el vídeo.`, `/app/artista/campanas/${campaignId}?t=creadores`, { kind: "counter_accepted", panel: false });
  return { ok: true, price_cents: r.price_cents };
}

/* ---------- Vídeos ---------- */

/**
 * Aprueba, pide cambios o rechaza un vídeo. Aprobar = función approve_video: cobro al creador + cargo a la
 * organización + vídeo aprobado + referido, en una transacción, con el precio de la propuesta aceptada.
 */
/** `by` = "auto": aprobación automática de la tarea de plazos (sin revisar en review_hours), sin actor; solo aprueba. */
export async function reviewVideo(actorId: string | null, by: "org" | "admin" | "auto", videoId: string, status: "approved" | "changes_requested" | "rejected", comment?: string): Promise<Res> {
  if (by === "auto" && status !== "approved") return { ok: false, error: "La revisión automática solo aprueba." };
  const admin = createAdminClient();
  const { data: v } = await admin.from("campaign_videos").select("id, campaign_id, creator_id, application_id").eq("id", videoId).maybeSingle();
  if (!v) return { ok: false, error: "Vídeo no encontrado." };
  const { data: c } = await admin.from("campaigns").select("name, org_id, start_date, review_mode").eq("id", v.campaign_id).maybeSingle();
  // «Gestionad las aprobaciones por mí»: los vídeos los decide Ritmya (approve_video y decide_video lo vuelven a comprobar).
  if (by === "org" && c?.review_mode === "ritmya") return { ok: false, error: RITMYA_REVIEWS };
  const name = c?.name ?? "la campaña";
  const videosHref = `${siteUrl()}/app/creador/videos`;

  if (status === "approved") {
    // Sin actor en la automática: approve_video lo guarda como nulo (decided_by).
    const { data, error } = await admin.rpc("approve_video", { p_video: videoId, p_actor: actorId as string, p_by: by, p_comment: comment || null });
    if (error) {
      // Los mensajes de bolsa y saldo de approve_video llevan cifras en neto: a la organización (también en el aviso de la
      // aprobación automática), sin cifras (auditoría 14/11/2026). Con la pista, el cron decide si avisa (L-P3).
      const hint = error.hint || undefined;
      if (by !== "admin" && hint === "budget_exceeded") return { ok: false, hint, error: "No queda presupuesto suficiente para este vídeo. Amplía el presupuesto desde la cabecera de la campaña o rechaza el vídeo." };
      if (by !== "admin" && hint === "insufficient_balance") return { ok: false, hint, error: "No hay saldo suficiente para este vídeo. Añade saldo o habla con Ritmya." };
      return { ok: false, hint, error: dbErrorMessage(error) };
    }
    // Borrador aprobado (#291): el creador ya puede publicarlo y pegar el enlace. Con pay_on = 'publication' el pago
    // llega al verificar la publicación.
    const r = data as { price_cents: number; paid?: boolean; publish_deadline_at?: string | null; budget_cents: number | null; spent_before_cents: number; spent_cents: number; committed_before_cents?: number; committed_cents?: number; balance_cents: number };
    // Vídeo enviado con su enlace (12/11/2026, sin aprobación automática): con el visto bueno empieza la comprobación de
    // la publicación (Apify) y, verificada, el pago. Los borradores aún no tienen enlace: no hay nada que comprobar.
    after(async () => {
      try {
        const { data: pv } = await admin.from("campaign_videos").select("publication_status").eq("id", videoId).maybeSingle();
        if (pv?.publication_status !== "submitted") return;
        const { publicationCheckBlocked } = await import("@/lib/publication-review");
        if (await publicationCheckBlocked(videoId)) return;
        const { verifyPublication } = await import("@/lib/views");
        await verifyPublication(videoId);
      } catch (e) {
        reportError("reviewVideo: verificación tras aprobar", e, { video: videoId });
      }
    });
    const paid = r.paid !== false;
    // Lo que recibe el creador: el precio sin el sobreprecio y menos su comisión (el artista solo ve el cargo a la bolsa).
    const { data: va } = v.application_id ? await admin.from("campaign_applications").select("markup_pct, creator_fee_pct").eq("id", v.application_id).maybeSingle() : { data: null };
    const creatorCents = creatorNetCents(r.price_cents, va?.markup_pct, va?.creator_fee_pct);
    const deadline = r.publish_deadline_at ? new Date(r.publish_deadline_at).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Madrid" }) : null;
    // Enviado ya con su enlace (flujo del 12/11/2026): está publicado y solo queda comprobarlo; no hay que publicar otro.
    const { data: pub } = await admin.from("campaign_videos").select("publication_status").eq("id", videoId).maybeSingle();
    const linked = pub?.publication_status === "submitted" || pub?.publication_status === "verified";
    mailCreator(
      v.creator_id,
      () => linked ? ({
        subject: `Vídeo aprobado · ${name}`,
        text: `Tu vídeo en «${name}» está aprobado.${paid ? ` Tienes ${formatMoney(creatorCents)} nuevos disponibles en Mi cartera.` : ` Cobrarás ${formatMoney(creatorCents)} cuando comprobemos que sigue publicado.`} No tienes que hacer nada más: no lo borres ni lo hagas privado hasta que termine la campaña.${comment ? ` Comentario: ${comment}` : ""}`,
        cta: { label: "Ver mis vídeos", href: videosHref },
      }) : ({
        subject: `Vídeo aprobado · ${name}`,
        text: `Tu vídeo en «${name}» está aprobado.${paid ? ` Tienes ${formatMoney(creatorCents)} nuevos disponibles en Mi cartera.` : ` Cobrarás ${formatMoney(creatorCents)} cuando comprobemos la publicación.`} Ahora publícalo en tu red con el sound, los hashtags y las menciones de la campaña y pega el enlace en Mis campañas → Pendientes de publicar${deadline ? ` antes del ${deadline}` : ""}.${c?.start_date && c.start_date > todayMadrid() ? ` No lo publiques antes del ${c.start_date.split("-").reverse().join("/")}, cuando empieza la campaña.` : ""}${comment ? ` Comentario: ${comment}` : ""}`,
        cta: { label: "Publicar y pegar el enlace", href: videosHref },
      }),
      `video:${videoId}`,
    );
    // Bolsa usada = gastado + comprometido (aprobados que se pagan al publicarse, bonus reservados y la reserva de premios): con pay_on =
    // 'publication' aprobar no gasta, pero sí ocupa la bolsa, y es lo que decide si se pueden aprobar más vídeos.
    const usedBefore = r.spent_before_cents + (r.committed_before_cents ?? 0);
    const usedAfter = r.spent_cents + (r.committed_cents ?? 0);
    // Lo que queda, como la barra de la campaña (campaign_budget.free_cents): descuenta también los otros vídeos en
    // revisión, que campaign_committed no cuenta. Si no se puede leer, la cuenta sin ellos.
    const budgetCents = r.budget_cents;
    const left = budgetCents != null ? await campaignBudget(v.campaign_id).then((b) => b.free_cents ?? budgetCents - usedAfter).catch(() => budgetCents - usedAfter) : null;
    // La organización ve los importes en bruto (con su % de servicio dentro): sus avisos y, si aprueba ella, el mensaje.
    // El cargo y el precio, con el % de la campaña; el saldo, con el de la organización.
    const orgFmt = c ? await campaignMoney(v.campaign_id, c.org_id) : formatMoney;
    const balFmt = c ? await orgMoney(c.org_id) : formatMoney;
    const orgPrice = orgFmt;
    const orgLeft = c ? await orgLeftMoney(v.campaign_id) : formatMoney;
    const fmt = by === "org" || by === "admin" ? orgPrice : formatMoney;
    if (c && paid) {
      const href = `/app/artista/campanas/${v.campaign_id}?t=videos`;
      // Cada cargo al saldo queda en el panel; si lo aprueba Ritmya, además por email (#143).
      // El cargo, como en Saldo y facturas (÷ 0,80, docs/precios-y-comisiones.md §3): así cuadra con el saldo que baja.
      await notifyOrg(c.org_id, `Cargo de ${orgFmt(r.price_cents)} · vídeo aprobado en ${name}`, `${by === "admin" ? "Ritmya ha aprobado" : by === "auto" ? "Se ha aprobado automáticamente (nadie lo revisó a tiempo)" : "Se ha aprobado"} un vídeo de «${name}»: ${orgFmt(r.price_cents)} cargados a vuestro saldo (queda ${balFmt(r.balance_cents)})${left != null ? ` y ${orgLeft(left)} en el presupuesto` : ""}.`, href, { kind: "charge", email: by !== "org" });
    }
    if (c) {
      const crossed = budgetThresholdCrossed(r.budget_cents, usedBefore, usedAfter);
      if (crossed) {
        await notifyOrg(c.org_id, crossed === 100 ? `Presupuesto agotado en ${name}` : `Presupuesto al 80 % en ${name}`, crossed === 100 ? `El presupuesto de «${name}» se ha agotado: no se podrán aprobar más vídeos hasta que lo amplíes.` : `Ya se ha gastado o comprometido el 80 % del presupuesto de «${name}», contando la reserva de la bolsa de premios (quedan ${orgLeft(left)} en el presupuesto). Si quieres seguir aprobando vídeos, amplíalo desde la campaña.`, `/app/artista/campanas/${v.campaign_id}`, { kind: "budget", onlyOwners: true });
      }
    }
    return {
      ok: true,
      info: paid
        ? `Cargo al presupuesto: ${(by === "org" || by === "admin" ? orgFmt : formatMoney)(r.price_cents)}${left != null ? ` · quedan ${(by === "org" || by === "admin" ? orgLeft : formatMoney)(left)} en el presupuesto` : ""}.${linked ? " Comprobamos la publicación y se paga al creador." : " Ahora tiene que publicarlo y pegar el enlace."}`
        : `Aprobado. ${fmt(r.price_cents)} quedan comprometidos en el presupuesto y se pagan al verificar la publicación.`,
    };
  }

  if (by === "auto" || !actorId) return { ok: false, error: "Falta quien decide." };
  const { error } = await admin.rpc("decide_video", { p_video: videoId, p_actor: actorId, p_by: by, p_status: status, p_comment: comment || null });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  mailCreator(
    v.creator_id,
    () =>
      status === "changes_requested"
        ? { subject: `Cambios en tu vídeo · ${name}`, text: `Piden cambios en tu vídeo de «${name}»${comment ? `: ${comment}` : ""}. Rehazlo, publícalo y pega el enlace nuevo en Mis vídeos.`, cta: { label: "Mis vídeos", href: videosHref } }
        : { subject: `Vídeo no aprobado · ${name}`, text: `No han aprobado tu vídeo de «${name}»${comment ? `: ${comment}` : ""}. En esta campaña ya no cuenta.`, cta: { label: "Mis vídeos", href: videosHref } },
    `video:${videoId}`,
  );
  return { ok: true, info: status === "changes_requested" ? "Cambios pedidos: se lo hemos enviado al creador." : "Vídeo rechazado: se lo hemos enviado al creador." };
}

/**
 * La campaña del vídeo tiene «Gestionad las aprobaciones por mí» (review_mode = 'ritmya'): la organización no
 * decide sus vídeos (ni anula aprobaciones ni verifica publicaciones a mano). Devuelve el mensaje para la
 * organización o null.
 */
export async function orgVideoDecisionBlocked(videoId: string): Promise<string | null> {
  const admin = createAdminClient();
  const { data: v } = await admin.from("campaign_videos").select("campaign_id").eq("id", videoId).maybeSingle();
  if (!v) return null;
  const { data: c } = await admin.from("campaigns").select("review_mode").eq("id", v.campaign_id).maybeSingle();
  return c?.review_mode === "ritmya" ? RITMYA_REVIEWS : null;
}

/**
 * Aviso del cargo de un vídeo que se paga al verificar su publicación (pay_on = 'publication', #304): el mismo
 * aviso de cargo y de umbrales de bolsa (80 % y 100 %) que al aprobar y pagar (#143).
 */
export async function notifyPublicationCharge(campaignId: string, priceCents: number, by: "org" | "admin" | "system", opts: { wait?: boolean } = {}): Promise<void> {
  const admin = createAdminClient();
  const { data: c } = await admin.from("campaigns").select("name, org_id").eq("id", campaignId).maybeSingle();
  if (!c) return;
  // Aviso posterior al cargo (ya hecho): si no se puede leer la bolsa o el saldo, no se avisa con 0 € y no rompe la acción.
  const totals = await Promise.all([campaignBudget(campaignId), orgBalance(c.org_id)]).catch((e) => {
    reportError("notifyPublicationCharge", e, { campaignId });
    return null;
  });
  if (!totals) return;
  const [budget, balance] = totals;
  const left = budget.budget_cents != null ? (budget.free_cents ?? budget.budget_cents - budget.spent_cents) : null;
  const who = by === "admin" ? "Ritmya ha verificado" : by === "system" ? "Hemos verificado" : "Se ha verificado";
  const [bfmt, balFmt, lfmt] = await Promise.all([campaignMoney(campaignId, c.org_id), orgMoney(c.org_id), orgLeftMoney(campaignId)]);
  // El cargo, como en Saldo y facturas (÷ 0,80): así cuadra con el saldo que baja.
  await notifyOrg(c.org_id, `Cargo de ${bfmt(priceCents)} · publicación verificada en ${c.name}`, `${who} la publicación de un vídeo de «${c.name}»: ${bfmt(priceCents)} cargados a vuestro saldo (queda ${balFmt(balance)})${left != null ? ` y ${lfmt(left)} en el presupuesto` : ""}.`, `/app/artista/campanas/${campaignId}?t=videos`, { kind: "charge", email: by !== "org", wait: opts.wait });
  // Sin aviso del 80/100 %: este importe ya ocupaba la bolsa desde la aprobación del borrador, y el aviso salió entonces (reviewVideo).
}

/** Aviso de umbral de la bolsa (80 % y 100 %) tras un cargo de `chargedCents` ya incluido en `budget` (también el del bonus). */
export async function notifyBudgetThreshold(campaignId: string, orgId: string, name: string, budget: Pick<CampaignBudget, "budget_cents" | "spent_cents"> & { free_cents?: number | null }, chargedCents: number, opts: { wait?: boolean } = {}): Promise<void> {
  const left = budget.budget_cents != null ? (budget.free_cents ?? budget.budget_cents - budget.spent_cents) : null;
  const crossed = budgetThresholdCrossed(budget.budget_cents, budget.spent_cents - chargedCents, budget.spent_cents);
  if (crossed) {
    const fmt = await orgLeftMoney(campaignId);
    await notifyOrg(orgId, crossed === 100 ? `Presupuesto agotado en ${name}` : `Presupuesto al 80 % en ${name}`, crossed === 100 ? `El presupuesto de «${name}» se ha agotado: no se podrán aprobar más vídeos hasta que lo amplíes.` : `Ya se ha gastado el 80 % del presupuesto de «${name}» (quedan ${fmt(left)}). Si quieres seguir aprobando vídeos, amplíalo desde la campaña.`, `/app/artista/campanas/${campaignId}`, { kind: "budget", onlyOwners: true, wait: opts.wait });
  }
}

/**
 * La organización anula una aprobación hecha por error (#142): 48 h, aunque ya esté publicado. Si el creador ya pidió o
 * cobró ese dinero, se lo queda y lo asume Ritmya (pregunta 5 de Codex, 21/12/2026): `kept` en la respuesta.
 */
export async function reverseVideoApproval(actorId: string, videoId: string, reason: string, by: "org" | "admin" = "org"): Promise<Res> {
  const admin = createAdminClient();
  // Ritmya, sin límite de tiempo (admin_reverse_video, 21/12/2026): el mismo dinero que cuando anula la organización.
  const { data, error } = by === "admin"
    ? await admin.rpc("admin_reverse_video", { p_video: videoId, p_actor: actorId, p_reason: reason })
    : await admin.rpc("org_reverse_video", { p_video: videoId, p_actor: actorId, p_reason: reason, p_window_hours: 48 });
  const who = by === "admin" ? "Ritmya" : "La organización";
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const r = data as { creator_id: string; campaign_id: string; charge_reversed_cents: number; amount_cents: number; paid?: boolean; kept?: boolean; referral?: string | null };
  // Sin pagar (pay_on = 'publication', #304): no hay dinero que devolver, solo se libera lo comprometido en la bolsa.
  const paid = r.paid !== false;
  const { data: c } = await admin.from("campaigns").select("name").eq("id", r.campaign_id).maybeSingle();
  mailCreator(
    r.creator_id,
    () => ({
      subject: `Aprobación anulada · ${c?.name ?? "campaña"}`,
      text: r.kept
        ? `${who} ha anulado la aprobación de tu vídeo en «${c?.name ?? "la campaña"}». Lo que ya habías pedido o cobrado (${formatMoney(r.amount_cents)}) es tuyo: no te lo descontamos. Motivo: ${reason}. Si no estás de acuerdo, escríbenos.`
        : paid
        ? `${who} ha anulado la aprobación de tu vídeo en «${c?.name ?? "la campaña"}» y se ha retirado de tu saldo (${formatMoney(r.amount_cents)}). Motivo: ${reason}. Si no estás de acuerdo, escríbenos.`
        : `${who} ha anulado la aprobación de tu vídeo en «${c?.name ?? "la campaña"}»: no lo publiques. Motivo: ${reason}. Si no estás de acuerdo, escríbenos.`,
      cta: { label: "Mis vídeos", href: `${siteUrl()}/app/creador/${paid ? "dinero" : "videos"}` },
    }),
    `video:${videoId}`,
  );
  if (by === "org") mailAdmins("aprobación anulada", { name: "Panel de la organización", email: "noreply@ritmya.com" }, `Vídeo ${videoId} de «${c?.name ?? r.campaign_id}»: aprobación anulada por la organización (${formatMoney(r.amount_cents)}${paid ? "" : ", aún sin pagar"}${r.kept ? "; el creador ya lo había pedido o cobrado y se lo queda: lo asume Ritmya" : ""}). Motivo: ${reason}${r.referral === "locked" ? ". Ojo: la comisión de referido de este vídeo ya está en un cobro o pagada y no se ha cancelado: corrígela con un ajuste al padrino." : ""}`, `/app/admin/campanas/${r.campaign_id}`);
  // Mensaje para la organización: en bruto.
  const { data: co } = await admin.from("campaigns").select("org_id").eq("id", r.campaign_id).maybeSingle();
  // Lo que vuelve (el cargo anulado) y lo comprometido, con el % de la campaña, como se cargó.
  const fmt = co ? await campaignMoney(r.campaign_id, co.org_id) : formatMoney;
  const back = fmt;
  if (by === "admin") return { ok: true, info: r.kept ? `Aprobación anulada. El creador se queda lo que ya había pedido o cobrado (${formatMoney(r.amount_cents)}): lo asume Ritmya; a la organización le vuelven ${back(r.charge_reversed_cents)}.` : paid ? `Aprobación anulada: ${back(r.charge_reversed_cents)} vuelven al presupuesto y al saldo de la organización.` : `Aprobación anulada: ${fmt(r.amount_cents)} dejan de estar comprometidos en el presupuesto.` };
  return { ok: true, info: paid ? `Aprobación anulada: ${back(r.charge_reversed_cents)} vuelven al presupuesto y a tu saldo.` : `Aprobación anulada: ${fmt(r.amount_cents)} dejan de estar comprometidos en el presupuesto.` };
}

/* ---------- Dinero de la organización ---------- */

/*
 * Totales de dinero: si la consulta falla, LANZAN (no devuelven 0 €, que se leería como un saldo real). En las
 * páginas lo recoge su error.tsx; en las acciones, quien llama lo convierte en un mensaje.
 */

/** Saldo de una organización = suma de todos sus movimientos (calculada en SQL, sin tope de filas). Lanza si falla. */
export async function orgBalance(orgId: string): Promise<number> {
  const { data, error } = await createAdminClient().rpc("org_balance", { p_org: orgId });
  if (error) {
    reportError("org_balance", error, { orgId });
    throw new Error("No se ha podido leer el saldo de la organización.");
  }
  return Number(data ?? 0);
}

/** Saldo libre = saldo − lo que aún pueden gastar las campañas abiertas con bolsa. Lanza si falla. */
export async function orgFreeBalance(orgId: string): Promise<number> {
  const { data, error } = await createAdminClient().rpc("org_free_balance", { p_org: orgId });
  if (error) {
    reportError("org_free_balance", error, { orgId });
    throw new Error("No se ha podido leer el saldo libre de la organización.");
  }
  return Number(data ?? 0);
}

/** Desglose del saldo de la organización (ingresos, servicio, vídeos, devoluciones y ajustes). Lanza si falla. */
export async function orgMoneySummary(orgId: string): Promise<OrgMoneySummary> {
  const { data, error } = await createAdminClient().rpc("org_money_summary", { p_org: orgId });
  if (error) {
    reportError("org_money_summary", error, { orgId });
    throw new Error("No se ha podido leer el saldo de la organización.");
  }
  return (data as unknown as OrgMoneySummary) ?? { balance_cents: 0, deposits_cents: 0, fees_cents: 0, charges_cents: 0, refunds_cents: 0, adjustments_cents: 0, services_cents: 0, movements: 0, credit_limit_cents: 0 };
}

/**
 * Tipo (earnings.kind: video, bonus…) del movimiento del creador ligado a cada cargo de la organización, para
 * etiquetar los cargos y anulaciones de bonus (#352). Por lotes de 200 ids.
 */
export async function earningKinds(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  const out = new Map<string, string>();
  const admin = createAdminClient();
  for (let i = 0; i < unique.length; i += 200) {
    const { data, error } = await admin.from("earnings").select("id, kind").in("id", unique.slice(i, i + 200));
    if (error) reportError("earningKinds", error);
    for (const e of data ?? []) out.set(e.id, e.kind);
  }
  return out;
}

/** Bolsa de la campaña: gastado (en neto), pendiente de aprobar y libre. Misma base que el control al aprobar. Lanza si falla. */
export async function campaignBudget(campaignId: string): Promise<CampaignBudget> {
  const { data, error } = await createAdminClient().rpc("campaign_budget", { p_campaign: campaignId });
  if (error) {
    reportError("campaign_budget", error, { campaignId });
    throw new Error("No se ha podido leer el presupuesto de la campaña.");
  }
  return (data as unknown as CampaignBudget) ?? { budget_cents: null, spent_cents: 0, pending_cents: 0, pending_videos: 0, free_cents: null, charges_cents: 0 };
}

/**
 * Ampliar la bolsa (#48): con saldo libre se aplica al momento; si no llega, queda pendiente del próximo
 * ingreso (se aplica sola al registrarlo) y se avisa a Ritmya.
 */
/**
 * Ampliar la bolsa. `extendDays` (0, 7 o 14; especificación de RITMYA, hoja de Ampliar): alarga también el fin de la
 * campaña. Si la ampliación se aplica al momento, aquí; si queda pendiente, se guarda en la petición y el trigger
 * campaign_budget_requests_extend_end alarga la fecha cuando se aplique.
 */
export async function extendCampaignBudget(actor: { id: string; name: string; email: string }, campaignId: string, cents: number, note?: string, requestId?: string, extendDays = 0): Promise<Res & { applied?: boolean }> {
  const admin = createAdminClient();
  // requestId: el mismo en cada reenvío del formulario (doble clic, reintento); la función no amplía dos veces.
  const { data, error } = await admin.rpc("extend_campaign_budget", { p_campaign: campaignId, p_cents: cents, p_actor: actor.id, p_note: note || null, ...(requestId ? { p_request_id: requestId } : {}) });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const r = data as { applied: boolean; duplicate?: boolean; budget_cents: number; free_cents: number; missing_cents?: number };
  const { data: c } = await admin.from("campaigns").select("name, org_id, end_date, start_date, kind").eq("id", campaignId).maybeSingle();
  let dateInfo = "";
  if (extendDays > 0 && !r.duplicate) {
    if (r.applied && c?.end_date) {
      // Como mucho un mes desde el inicio (A6 de la auditoría de Joan; campaigns_one_month lo vuelve a comprobar).
      const max = c.kind === "macro" ? null : maxCampaignEnd(c.start_date);
      const wanted = addDaysYmd(c.end_date, extendDays);
      const end = max && wanted > max ? (max > c.end_date ? max : c.end_date) : wanted;
      // Condicionado a la fecha leída: un doble envío no alarga dos veces.
      const { data: moved, error: dateError } = await admin.from("campaigns").update({ end_date: end }).eq("id", campaignId).eq("end_date", c.end_date).select("id");
      if (dateError) reportError("ampliar: alargar fecha", dateError, { campaign: campaignId });
      else if (end === c.end_date) dateInfo = " La campaña ya dura el máximo (un mes): la fecha de fin no cambia.";
      else if (moved?.length) dateInfo = ` La campaña termina ahora el ${formatDateEs(end)}${end !== wanted ? " (como mucho, un mes)" : ""}.`;
    } else if (!r.applied) {
      const { error: daysError } = await admin.from("campaign_budget_requests").update({ extend_days: extendDays }).eq("campaign_id", campaignId).eq("status", "pending");
      if (daysError) reportError("ampliar: días pendientes", daysError, { campaign: campaignId });
      else dateInfo = ` Al aplicarse, la campaña se alargará ${extendDays} días.`;
    }
  }
  // La amplía la organización: sus mensajes y avisos van en bruto (con su % de servicio dentro); el de Ritmya, en neto.
  // Bolsa y ampliación con el % de la campaña; el saldo libre, con el de la organización.
  const fmt = c ? await campaignMoney(campaignId, c.org_id) : formatMoney;
  const balFmt = c ? await orgMoney(c.org_id) : formatMoney;
  if (r.duplicate) return { ok: true, applied: r.applied, info: r.applied ? `Esa ampliación ya estaba hecha (doble envío): el presupuesto es de ${fmt(r.budget_cents)}.` : "Esa ampliación ya estaba pedida (doble envío): se aplicará sola al registrar tu ingreso." };
  if (r.applied) {
    if (c) await notifyOrg(c.org_id, `Presupuesto ampliado en ${c.name}`, `${actor.name} ha ampliado el presupuesto de «${c.name}» en ${fmt(cents)} (ahora ${fmt(r.budget_cents)}).`, `/app/artista/campanas/${campaignId}`, { kind: "budget_extended", email: false });
    return { ok: true, applied: true, info: `Presupuesto ampliado en ${fmt(cents)}: ahora es de ${fmt(r.budget_cents)}. ${r.free_cents >= 0 ? `Saldo libre restante: ${balFmt(r.free_cents)}.` : `Usas ${balFmt(-r.free_cents)} de tu crédito permitido.`}` + dateInfo };
  }
  mailAdmins("ampliar presupuesto", { name: actor.name, email: actor.email }, `«${c?.name ?? campaignId}»: piden ampliar el presupuesto en ${formatMoney(cents)}. Falta saldo libre: ${formatMoney(r.missing_cents ?? cents)}. Se aplicará sola al registrar el ingreso.${note ? `\n\n${note}` : ""}`, `/app/admin/campanas/${campaignId}`);
  return { ok: true, applied: false, info: `No hay saldo libre suficiente (faltan ${balFmt(r.missing_cents ?? cents)}). La ampliación queda pendiente y se aplicará sola en cuanto registremos tu ingreso; ya hemos avisado a Ritmya.` + dateInfo };
}

/**
 * Bajar el presupuesto de una campaña o pasar parte a otra de la organización (A10 de la auditoría de Joan, 06/12/2026;
 * hasta ahora «Ampliar presupuesto» solo subía). `cents` en neto. reduce_campaign_budget no deja bajar de lo gastado,
 * lo comprometido y su parte de premios (admin_set_campaign_budget); sin `toCampaign`, lo que se quita vuelve al saldo
 * libre. `expectedBudget`: el presupuesto (neto) que veía quien lo pide: si ha cambiado, no se toca nada.
 */
export async function reduceCampaignBudget(actor: { id: string; name: string; email: string }, campaignId: string, cents: number, expectedBudget: number, toCampaign?: string | null, note?: string): Promise<Res> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("reduce_campaign_budget", { p_campaign: campaignId, p_cents: cents, p_actor: actor.id, p_expected_budget: expectedBudget, ...(toCampaign ? { p_to: toCampaign } : {}), ...(note ? { p_note: note } : {}) });
  // Estos dos mensajes de la base de datos llevan importes en neto: al artista, sin cifras (L-D1; dejaban calcular el %).
  if (error?.hint === "pending_exists") return { ok: false, error: "Hay una ampliación pendiente de ingreso en esta campaña: anúlala antes de bajar el presupuesto." };
  if (error?.hint === "below_used") return { ok: false, error: "No puedes bajar tanto: el presupuesto no puede quedar por debajo de lo ya gastado, comprometido o reservado para premios. Recarga la página para ver cuánto puedes quitar." };
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const r = data as { budget_cents: number; to_campaign: string | null; to_budget_cents: number | null; free_cents: number };
  const { data: rows } = await admin.from("campaigns").select("id, name, org_id").in("id", [campaignId, ...(toCampaign ? [toCampaign] : [])]);
  const c = rows?.find((x) => x.id === campaignId);
  const t = toCampaign ? rows?.find((x) => x.id === toCampaign) : null;
  // En bruto, con el % de cada campaña (lo que ve el artista); el saldo libre, con el de la organización.
  const fmt = c ? await campaignMoney(campaignId, c.org_id) : formatMoney;
  const fmtTo = t && toCampaign ? await campaignMoney(toCampaign, t.org_id) : formatMoney;
  const balFmt = c ? await orgMoney(c.org_id) : formatMoney;
  // Con % de servicio distintos, el mismo neto se ve distinto en cada campaña (L-D5): se dice lo que sale y lo que entra.
  const moved = t ? (fmt(cents) === fmtTo(cents) ? fmt(cents) : `${fmt(cents)} (en «${t.name}», ${fmtTo(cents)})`) : fmt(cents);
  if (c) {
    const text = t
      ? `${actor.name} ha pasado ${moved} del presupuesto de «${c.name}» a «${t.name}». «${c.name}»: ${fmt(r.budget_cents)}; «${t.name}»: ${fmtTo(r.to_budget_cents ?? 0)}.`
      : `${actor.name} ha bajado el presupuesto de «${c.name}» en ${fmt(cents)} (ahora ${fmt(r.budget_cents)}).`;
    await notifyOrg(c.org_id, t ? `Presupuesto movido a ${t.name}` : `Presupuesto reducido en ${c.name}`, text, `/app/artista/campanas/${campaignId}`, { kind: "budget_reduced", email: false });
    mailAdmins(t ? "presupuesto movido" : "presupuesto reducido", { name: actor.name, email: actor.email }, text + (note ? `\n\n${note}` : ""), `/app/admin/campanas/${campaignId}`);
  }
  if (t) return { ok: true, info: `Hecho: ${fmt(cents) === fmtTo(cents) ? `${fmt(cents)} pasan a «${t.name}»` : `salen ${fmt(cents)} de esta campaña y «${t.name}» recibe ${fmtTo(cents)}`}. Esta campaña se queda con ${fmt(r.budget_cents)} y «${t.name}» sube a ${fmtTo(r.to_budget_cents ?? 0)}.` };
  return { ok: true, info: `Presupuesto reducido: ahora es de ${fmt(r.budget_cents)}. Lo que has quitado vuelve a tu saldo libre (${balFmt(Math.max(r.free_cents, 0))}).` };
}

/* ---------- Campaña: pausa y cierre ---------- */

/** Pausar o reanudar (#145): aviso a los creadores dentro y a Ritmya. */
export async function setCampaignPause(actor: { id: string; name: string; email: string }, by: "org" | "admin", campaignId: string, pause: boolean): Promise<Res> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("set_campaign_pause", { p_campaign: campaignId, p_actor: actor.id, p_by: by, p_pause: pause });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const r = data as { status: string; creators: string[] };
  const { data: c } = await admin.from("campaigns").select("name").eq("id", campaignId).maybeSingle();
  const name = c?.name ?? "la campaña";
  for (const id of r.creators ?? []) {
    mailCreator(id, () => (pause ? { subject: `Campaña en pausa · ${name}`, text: `«${name}» está en pausa: de momento no se pueden subir ni aprobar vídeos. Te avisaremos cuando se reanude; tus vídeos aprobados se mantienen.`, cta: { label: "Ver campañas", href: `${siteUrl()}/app/creador/campanas` } } : { subject: `Campaña reanudada · ${name}`, text: `«${name}» vuelve a estar en marcha: ya puedes subir tus vídeos.`, cta: { label: "Mis vídeos", href: `${siteUrl()}/app/creador/videos` } }), `campaign:${campaignId}`);
  }
  mailAdmins(pause ? "campaña pausada" : "campaña reanudada", { name: actor.name, email: actor.email }, `«${name}» ${pause ? "pausada" : "reanudada"} por la organización.`, `/app/admin/campanas/${campaignId}`);
  return { ok: true, info: pause ? `Campaña pausada. Avisamos a ${r.creators?.length ?? 0} creador(es) dentro y a Ritmya.` : "Campaña reanudada. Los creadores ya pueden volver a subir vídeos." };
}

/** Cancelar con motivo (#47): cierra propuestas, participaciones y vídeos pendientes y avisa a cada creador. */
export async function closeCampaign(actor: { id: string; name: string; email: string }, by: "org" | "admin", campaignId: string, reason: string): Promise<Res> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("close_campaign", { p_campaign: campaignId, p_actor: actor.id, p_by: by, p_reason: reason });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  // `inside`: los que estaban dentro (propuesta aceptada); el resto solo tenía una propuesta abierta (sin vídeos).
  const r = data as { creators: string[]; inside?: string[]; from: string };
  const { data: c } = await admin.from("campaigns").select("name, org_id").eq("id", campaignId).maybeSingle();
  const name = c?.name ?? "la campaña";
  const inside = new Set(r.inside ?? r.creators ?? []);
  for (const id of r.creators ?? []) {
    // Como notifyCampaignFinished: quien solo tenía una propuesta no ha enviado vídeos y recibe un texto sin ellos.
    const text = inside.has(id) ? `La campaña «${name}» se ha cancelado. Motivo: ${reason}. Tus vídeos ya aprobados se mantienen y cobras lo acordado; los pendientes se han cerrado.` : `La campaña «${name}» se ha cancelado y tu propuesta ya no sigue adelante. Motivo: ${reason}. Sigue atento: hay campañas nuevas cada semana.`;
    mailCreator(id, () => ({ subject: `Campaña cancelada · ${name}`, text, cta: { label: "Ver campañas", href: `${siteUrl()}/app/creador/campanas` } }), `campaign:${campaignId}`);
  }
  // Cancelada por Ritmya (B4 de la auditoría final): la organización también recibe el email, con el motivo; el aviso del
  // panel ya lo crea campaigns_on_status.
  if (by === "admin" && c?.org_id) await notifyOrg(c.org_id, `Campaña «${name}»: cancelada por Ritmya`, `Ritmya ha cancelado la campaña «${name}». Motivo: ${reason}. Lo que no se ha gastado vuelve a vuestro saldo libre; los vídeos ya aprobados se mantienen.`, `/app/artista/campanas/${campaignId}`, { kind: "campaign_status", panel: false }).catch((e) => reportError("closeCampaign: aviso a la organización", e, { campaignId }));
  mailAdmins("campaña cancelada", { name: actor.name, email: actor.email }, `«${name}» cancelada por ${by === "admin" ? "Ritmya" : "la organización"}. Motivo: ${reason}. Creadores avisados: ${r.creators?.length ?? 0}.`, `/app/admin/campanas/${campaignId}`);
  return { ok: true, info: `Campaña cancelada. Hemos avisado a ${r.creators?.length ?? 0} creador(es) y a Ritmya.` };
}

type Finished = { campaign_id: string; name: string; org_id: string; from: string; creators: string[]; pending_creators: string[] };
type CreatorMail = { subject: string; text: string; cta: { label: string; href: string } };

/** Correo a un creador esperando el resultado (tareas programadas): true si está hecho (mailDone) o no tiene email válido. */
async function mailCreatorNow(creatorId: string, m: CreatorMail): Promise<boolean> {
  const c: { email: string | null; error?: boolean } = await creatorContact(creatorId);
  if (c.error) return false; // no se pudo leer: se reintenta
  // También en su panel (Avisos, 19/11/2026), solo cuando la tarea queda hecha: si el correo falla, sendOnce la
  // reintenta y el aviso no se repite.
  const notice = () => addCreatorNotice(creatorId, { title: m.subject, body: m.text, href: m.cta.href });
  const to = deliverableEmail(c.email);
  if (!to) {
    await notice();
    await pushCreatorNotice(creatorId, { title: m.subject, body: m.text, href: m.cta.href });
    return true;
  }
  const done = mailDone(await sendEmail(simpleMail(to, m.subject, m.text, m.cta)));
  if (done) await notice();
  return done;
}

/**
 * Aviso a un creador: desde una acción, tras responder (mailCreator); desde la tarea diaria, una sola vez por clave y
 * reintentable (sendOnce).
 */
async function tellCreator(creatorId: string, m: CreatorMail, context: string, onceKey: string | null): Promise<boolean> {
  if (onceKey) return sendOnce(onceKey, () => mailCreatorNow(creatorId, m));
  mailCreator(creatorId, () => m, context);
  return true;
}

/**
 * Avisos de una campaña terminada (finish_campaign): a los creadores dentro y a los que tenían propuesta abierta y, si
 * la termina la fecha de fin, al equipo de la organización por email. La notificación del panel la crea el trigger
 * campaigns_on_status (aquí panel: false). Mismos textos que cuando la termina el admin desde su ficha.
 */
async function notifyCampaignFinished(r: Finished, by: "org" | "admin" | "system"): Promise<{ count: number; done: boolean }> {
  const inside = new Set(r.creators ?? []);
  const creators = [...new Set([...inside, ...(r.pending_creators ?? [])])];
  // done: todos los avisos han salido (o ya habían salido en otra pasada); si no, la cola lo reintenta.
  let done = true;
  for (const id of creators) {
    // Quien solo tenía una propuesta (ya cerrada) no ha enviado vídeos: recibe un texto sin ellos (como desde el admin).
    const text = inside.has(id) ? `La campaña «${r.name}» ha terminado. Los vídeos que ya enviaste se revisan igualmente; los aprobados se mantienen.` : `La campaña «${r.name}» ha terminado y tu propuesta ya no sigue adelante. Sigue atento: hay campañas nuevas cada semana.`;
    if (!(await tellCreator(id, { subject: `Campaña terminada · ${r.name}`, text, cta: { label: "Ver campañas", href: `${siteUrl()}/app/creador/campanas` } }, `campaign:${r.campaign_id}`, by === "system" ? `campaign-finished:${r.campaign_id}:${id}` : null))) done = false;
  }
  if (by === "admin") {
    // Terminada por Ritmya (B4 de la auditoría final): la organización también recibe el email.
    await notifyOrg(r.org_id, `Campaña «${r.name}»: terminada por Ritmya`, `Ritmya ha terminado la campaña «${r.name}». Aún podéis revisar los vídeos que estaban enviados; lo que no se ha gastado vuelve a vuestro saldo libre.`, `/app/artista/campanas/${r.campaign_id}`, { kind: "campaign_status", panel: false }).catch((e) => reportError("finishCampaign: aviso a la organización", e, { campaign: r.campaign_id }));
  }
  if (by === "system") {
    const org = await sendOnce(`campaign-finished:${r.campaign_id}:org`, async () => {
      const n = await notifyOrg(r.org_id, `Campaña «${r.name}»: terminada`, `la campaña «${r.name}» ha terminado: ha llegado su fecha de fin. Aún podéis revisar los vídeos que estaban enviados.`, `/app/artista/campanas/${r.campaign_id}`, { kind: "campaign_status", panel: false, wait: true });
      return n.failed === 0 && !n.errors.length;
    });
    if (!org) done = false;
  }
  return { count: creators.length, done };
}

/** La organización (responsable) termina la campaña antes de tiempo (#F3). Mismos efectos que el admin o la fecha de fin. */
export async function finishCampaign(actor: { id: string; name: string; email: string }, campaignId: string, by: "org" | "admin" = "org"): Promise<Res> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("finish_campaign", { p_campaign: campaignId, p_actor: actor.id, p_by: by });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const r = data as unknown as Finished;
  const { count: n } = await notifyCampaignFinished(r, by);
  if (by === "org") mailAdmins("campaña terminada", { name: actor.name, email: actor.email }, `«${r.name}» terminada por la organización. Creadores avisados: ${n}.`, `/app/admin/campanas/${campaignId}`);
  return { ok: true, info: `Campaña terminada. Hemos avisado a ${n} creador(es). Aún puedes revisar los vídeos que estaban enviados.` };
}

/**
 * Tarea diaria: termina las campañas cuya fecha de fin ya pasó. Los avisos a creadores y organización quedan en la
 * cola cron_notice_queue en la misma transacción (finish_due_campaigns_queued) y los envía drainCronNotices: si la
 * función se corta, lo que falta sale en la siguiente pasada.
 */
export async function finishDueCampaigns(): Promise<{ finished: number }> {
  const { data, error } = await createAdminClient().rpc("finish_due_campaigns_queued");
  if (error) throw new Error(error.message);
  return { finished: Number(data ?? 0) };
}

type Released = { video_id: string; creator_id: string; campaign_id: string; campaign_name: string; org_id: string; price_cents: number };

/**
 * Avisos de un vídeo aprobado que se libera sin publicar: al creador (que no lo publique) y a la organización (panel
 * y email; no hay trigger que cree este aviso). Desde la tarea diaria, cada correo una sola vez (sendOnce).
 */
async function notifyReleasedVideo(r: Released, reason: string, by: "admin" | "system"): Promise<boolean> {
  const why = /[.!?]$/.test(reason.trim()) ? reason.trim() : `${reason.trim()}.`;
  const once = by === "system" ? `video-released:${r.video_id}` : null;
  const creator = await tellCreator(
    r.creator_id,
    {
      subject: by === "system" ? `Aprobación caducada · ${r.campaign_name}` : `Aprobación liberada · ${r.campaign_name}`,
      text: `${by === "system" ? "La aprobación de tu vídeo en" : "Ritmya ha liberado la aprobación de tu vídeo en"} «${r.campaign_name}» ya no cuenta: no lo publiques. Motivo: ${why} Si crees que es un error, escríbenos.`,
      cta: { label: "Mis vídeos", href: `${siteUrl()}/app/creador/videos` },
    },
    `video:${r.video_id}`,
    once ? `${once}:creator` : null,
  );
  const subject = `Vídeo aprobado sin publicar liberado · ${r.campaign_name}`;
  const text = `${(await campaignMoney(r.campaign_id, r.org_id))(r.price_cents)} dejan de estar comprometidos en el presupuesto de «${r.campaign_name}»: un vídeo aprobado no se publicó y su aprobación ${by === "system" ? "ha caducado" : "la ha liberado Ritmya"}. Motivo: ${why}`;
  const href = `/app/artista/campanas/${r.campaign_id}?t=videos`;
  if (!once) {
    await notifyOrg(r.org_id, subject, text, href, { kind: "video_released" });
    return true;
  }
  // Panel una vez (también si la cola reintenta el aviso tras un corte); el correo, reintentable.
  await sendOnce(`${once}:panel`, async () => {
    await notifyOrg(r.org_id, subject, text, href, { kind: "video_released", email: false });
    return true;
  });
  const org = await sendOnce(`${once}:org`, async () => {
    const n = await notifyOrg(r.org_id, subject, text, href, { kind: "video_released", panel: false, wait: true });
    return n.failed === 0 && !n.errors.length;
  });
  return creator && org;
}

/**
 * Admin: libera el compromiso de un vídeo aprobado que no se ha pagado ni verificado (#F2). El vídeo pasa a rechazado
 * con el motivo, sale de la bolsa y del saldo comprometidos y se libera su reserva de bonus. No mueve dinero.
 */
export async function releaseApprovedVideo(actorId: string, videoId: string, reason: string): Promise<Res> {
  const { data, error } = await createAdminClient().rpc("release_approved_video", { p_video: videoId, p_actor: actorId, p_by: "admin", p_reason: reason });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const r = data as unknown as Released;
  await notifyReleasedVideo(r, reason, "admin");
  return { ok: true, info: `Compromiso liberado: ${formatMoney(r.price_cents)} vuelven a estar libres en el presupuesto. Avisamos al creador y a la organización.` };
}

/* ---------- Plazos automáticos (auditoría de Joan, 05/12/2026) ---------- */

type CounterExpired = { application_id: string; campaign_id: string; creator_id: string; campaign_name: string; org_id: string; hours?: number };
type DeadlineRemoved = { application_id: string; campaign_id: string; creator_id: string; campaign_name: string; org_id: string; extended?: boolean };

/** Aviso de una tarea a un creador: correo + aviso del panel (tellCreator) y push, cada uno una sola vez. */
async function tellCreatorWithPush(creatorId: string, key: string, m: CreatorMail): Promise<boolean> {
  await sendOnce(`${key}:push`, async () => {
    await pushCreatorNotice(creatorId, { title: m.subject, body: m.text, href: m.cta.href });
    return true;
  });
  return tellCreator(creatorId, m, key, `${key}:creator`);
}

async function creatorName(creatorId: string): Promise<string> {
  const { data } = await createAdminClient().from("creators").select("display_name").eq("user_id", creatorId).maybeSingle();
  return data?.display_name || "Un creador";
}

/** Contraoferta caducada (expire_deadlines_queued): el creador no entra; se avisa a los dos. */
async function notifyCounterExpired(r: CounterExpired): Promise<boolean> {
  const key = `counter-expired:${r.application_id}`;
  const h = r.hours ?? 24;
  const creator = await tellCreatorWithPush(r.creator_id, key, {
    subject: `Contraoferta caducada · ${r.campaign_name}`,
    text: `No respondiste en ${h} h a la contraoferta de «${r.campaign_name}», así que ha caducado y no entras en la campaña. Si sigue abierta, puedes volver a proponer tu precio.`,
    cta: { label: "Ver campañas", href: `${siteUrl()}/app/creador/campanas` },
  });
  const org = await sendOnce(`${key}:org`, async () => {
    await notifyOrg(r.org_id, `Contraoferta caducada · ${r.campaign_name}`, `${await creatorName(r.creator_id)} no respondió en ${h} h a tu contraoferta en «${r.campaign_name}»: ha caducado y no entra en la campaña.`, `/app/artista/campanas/${r.campaign_id}`, { kind: "counter_expired", email: false });
    return true;
  });
  return creator && org;
}

/** Baja por plazo vencido (expire_deadlines_queued): su reserva vuelve a la bolsa; se avisa a los dos. */
async function notifyDeadlineRemoved(r: DeadlineRemoved): Promise<boolean> {
  const key = `deadline-removed:${r.application_id}`;
  const creator = await tellCreatorWithPush(r.creator_id, key, {
    subject: `Has salido de la campaña · ${r.campaign_name}`,
    text: `No entregaste tu vídeo de «${r.campaign_name}» ${r.extended ? "en el tiempo extra que te dio el artista" : "en el plazo"}, así que has salido de la campaña. Si crees que es un error, escríbenos desde Ayuda.`,
    cta: { label: "Ver campañas", href: `${siteUrl()}/app/creador/campanas` },
  });
  const subject = `Baja por plazo vencido · ${r.campaign_name}`;
  const text = `${await creatorName(r.creator_id)} no entregó su vídeo de «${r.campaign_name}» ${r.extended ? "en el tiempo extra que le diste" : "en el plazo y no se le dio más tiempo"}: ha salido de la campaña y lo que tenía reservado vuelve al presupuesto.`;
  const href = `/app/artista/campanas/${r.campaign_id}`;
  // El aviso del panel, una sola vez; el correo, reintentable aparte (antes iban juntos y, si fallaba un correo, cada
  // reintento de la cola volvía a crear el aviso del panel; auditoría post-Joan).
  await sendOnce(`${key}:org-panel`, async () => {
    await notifyOrg(r.org_id, subject, text, href, { kind: "deadline", email: false });
    return true;
  });
  const org = await sendOnce(`${key}:org`, async () => {
    const n = await notifyOrg(r.org_id, subject, text, href, { kind: "deadline", panel: false, wait: true });
    return n.failed === 0 && !n.errors.length;
  });
  return creator && org;
}

/** Venció el plazo de un vídeo de más (admin_offer_videos): se retira la oferta; sigue dentro con lo que ya entregó. */
async function notifyExtraVideoExpired(r: DeadlineRemoved & { deadline_at?: string }): Promise<boolean> {
  // Con el plazo en la clave: a un mismo creador se le puede ofrecer (y vencer) más de una vez.
  const key = `extra-video-expired:${r.application_id}:${r.deadline_at ?? ""}`;
  const creator = await tellCreatorWithPush(r.creator_id, key, {
    subject: `Se acabó el plazo de tu nuevo vídeo · ${r.campaign_name}`,
    text: `No entregaste a tiempo el nuevo vídeo que te ofrecimos en «${r.campaign_name}», así que hemos retirado la oferta. Lo que ya entregaste sigue igual.`,
    cta: { label: "Ver mis campañas", href: `${siteUrl()}/app/creador/mis-campanas` },
  });
  const org = await sendOnce(`${key}:org`, async () => {
    await notifyOrg(r.org_id, `Vídeo no entregado · ${r.campaign_name}`, `${await creatorName(r.creator_id)} no entregó a tiempo el nuevo vídeo de «${r.campaign_name}»: lo reservado vuelve al presupuesto. Sus otros vídeos siguen igual.`, `/app/artista/campanas/${r.campaign_id}`, { kind: "deadline", email: false });
    return true;
  });
  return creator && org;
}

/** Tarea horaria: contraofertas sin respuesta y creadores fuera de plazo (expire_deadlines_queued); los avisos van a la cola. */
export async function expireDeadlines(): Promise<{ counters_expired: number; deadline_removed: number }> {
  const { data, error } = await createAdminClient().rpc("expire_deadlines_queued");
  if (error) throw new Error(error.message);
  const r = (data ?? {}) as { counters_expired?: number; deadline_removed?: number };
  return { counters_expired: Number(r.counters_expired ?? 0), deadline_removed: Number(r.deadline_removed ?? 0) };
}

/**
 * Tarea horaria: los vídeos enviados sin revisar en review_hours (72 h) se aprueban solos (reviewVideo con by = "auto":
 * mismo camino que si los aprueba el artista, con sus avisos y la comprobación de la publicación). Si no se puede (p.
 * ej. no queda presupuesto), se avisa una vez a la organización y se reintenta en la siguiente pasada. Solo se avisa por
 * presupuesto, saldo o máximo de vídeos; si ya no tocaba (revisado, en pausa, cerrada: autoApproveSkipped) no se cuenta (L-P3).
 */
export async function autoApproveDueVideos(opts: { deadline: number }): Promise<{ auto_approved: number; auto_blocked: number; review_deferred: number }> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("review_due_videos", { p_limit: 200 });
  if (error) throw new Error(error.message);
  if (!data?.length) return { auto_approved: 0, auto_blocked: 0, review_deferred: 0 };
  const flow = await getCampaignFlow();
  let approved = 0;
  let blocked = 0;
  let deferred = 0;
  for (const v of data) {
    if (Date.now() > opts.deadline - 15_000) {
      deferred++;
      continue;
    }
    const r = await reviewVideo(null, "auto", v.id, "approved", `Aprobado automáticamente: nadie lo revisó en ${flow.review_hours} h.`);
    const { data: c } = await admin.from("campaigns").select("name, org_id").eq("id", v.campaign_id).maybeSingle();
    if (r.ok) {
      approved++;
      // Con el pago al publicar no hay aviso de cargo al aprobar: se avisa aquí de la aprobación.
      if (c && flow.pay_on === "publication") {
        await sendOnce(`auto-approved:${v.id}`, async () => {
          await notifyOrg(c.org_id, `Vídeo aprobado automáticamente · ${c.name}`, `Un vídeo de «${c.name}» llevaba ${flow.review_hours} h sin revisar y se ha aprobado solo. Se paga al creador cuando comprobemos la publicación.`, `/app/artista/campanas/${v.campaign_id}?t=videos`, { kind: "video" });
          return true;
        });
      }
    } else if (autoApproveSkipped(r.hint)) {
      // Ya no toca (el artista lo acaba de revisar, la campaña o la organización está en pausa, o ya no está pendiente):
      // ni cuenta como bloqueo ni gasta el aviso de un bloqueo real posterior (L-P3).
      continue;
    } else {
      blocked++;
      // Al final de la cola (LOG-3): un vídeo que no se puede aprobar no tapa a los siguientes en cada pasada.
      const { error: triedError } = await admin.from("campaign_videos").update({ auto_tried_at: new Date().toISOString() }).eq("id", v.id);
      if (triedError) reportError("aprobación automática: auto_tried_at", triedError, { videoId: v.id });
      if (c && autoApproveWarns(r.hint)) {
        await sendOnce(`auto-approve-blocked:${v.id}`, async () => {
          await notifyOrg(c.org_id, `Vídeo sin revisar · ${c.name}`, `Un vídeo de «${c.name}» lleva más de ${flow.review_hours} h sin revisar y no se ha podido aprobar solo (${r.error ?? "error"}). Revísalo cuanto antes.`, `/app/artista/campanas/${v.campaign_id}?t=videos`, { kind: "video" });
          return true;
        });
      }
    }
  }
  return { auto_approved: approved, auto_blocked: blocked, review_deferred: deferred };
}

/** Intentos por aviso de la cola: pasados, se da por cerrado (queda en el registro de errores). */
const QUEUE_MAX_ATTEMPTS = 5;

/**
 * Envía los avisos pendientes de la cola cron_notice_queue (campañas terminadas por fecha, aprobados caducados, plazos
 * vencidos y plazos de las colaboraciones con pasos) con
 * hora límite: lo que no cabe, o falla, se reintenta en la siguiente pasada. Cada correo va con sendOnce, así que
 * repetir un aviso a medias (tras un corte) no duplica lo que ya salió. Las filas se reclaman antes de enviarlas
 * (claim_cron_notices: for update skip locked, reclamo de 10 minutos): dos pasadas a la vez no se pisan, y una no da
 * por hecho un aviso que la otra está enviando (y que puede fallar).
 */
export async function drainCronNotices(opts: { deadline: number; limit?: number }) {
  const admin = createAdminClient();
  // Limpieza: los avisos hechos hace más de 30 días ya no sirven.
  const { error: cleanError } = await admin.from("cron_notice_queue").delete().not("done_at", "is", null).lt("done_at", new Date(Date.now() - 30 * 86_400_000).toISOString());
  if (cleanError) reportError("cola de avisos: limpieza", cleanError);
  const { data: claimed, error } = await admin.rpc("claim_cron_notices", { p_limit: opts.limit ?? 500 });
  if (error) throw new Error(error.message);
  const data = [...(claimed ?? [])].sort((a, b) => a.id - b.id);
  let sent = 0;
  let retry = 0;
  let deferred = 0;
  let errors = 0;
  for (const q of data ?? []) {
    if (Date.now() > opts.deadline - 15_000) {
      deferred++;
      // Sin tiempo: se suelta el reclamo para que la siguiente pasada lo envíe sin esperar a que caduque.
      const { error: rError } = await admin.from("cron_notice_queue").update({ claimed_at: null }).eq("id", q.id).is("done_at", null);
      if (rError) reportError("cola de avisos: soltar", rError, { id: q.id });
      continue;
    }
    let done = false;
    try {
      if (q.kind === "campaign_finished") done = (await notifyCampaignFinished(q.payload as unknown as Finished, "system")).done;
      else if (q.kind === "video_released") {
        const r = q.payload as unknown as Released & { days?: number };
        done = await notifyReleasedVideo(r, `No se publicó en los ${r.days ?? 7} días siguientes al plazo de publicación.`, "system");
      } else if (q.kind === "counter_expired") done = await notifyCounterExpired(q.payload as unknown as CounterExpired);
      else if (q.kind === "deadline_removed") done = await notifyDeadlineRemoved(q.payload as unknown as DeadlineRemoved);
      else if (q.kind === "extra_video_expired") done = await notifyExtraVideoExpired(q.payload as unknown as DeadlineRemoved & { deadline_at?: string });
      else if (q.kind === "collab_deadline") {
        // Plazos de las colaboraciones con pasos (B5 / LOG-05): import dinámico, el módulo del cron importa avisos de aquí.
        const { notifyCollabDeadline } = await import("@/lib/cron/collab-deadlines");
        done = await notifyCollabDeadline(q.payload as unknown as CollabDeadline);
      } else done = true;
    } catch (e) {
      reportError("cola de avisos", e, { id: q.id, kind: q.kind });
    }
    const attempts = q.attempts + 1;
    const close = done || attempts >= QUEUE_MAX_ATTEMPTS;
    if (done) sent++;
    else if (close) {
      errors++;
      reportError("cola de avisos: sin enviar tras varios intentos", new Error(q.kind), { id: q.id });
    } else retry++;
    const { error: uError } = await admin.from("cron_notice_queue").update({ attempts, done_at: close ? new Date().toISOString() : null, claimed_at: null }).eq("id", q.id);
    if (uError) reportError("cola de avisos: marcar", uError, { id: q.id });
  }
  return { queued_notices: data.length, notices_done: sent, notices_retry: retry, notices_deferred: deferred, errors };
}

/* ---------- Creadores dentro ---------- */

/** Da de baja a un creador que está dentro (org o admin) con motivo; sus vídeos pendientes se rechazan (#45). */
export async function removeCreatorFromCampaign(actorId: string, by: "org" | "admin", appId: string, reason: string): Promise<Res> {
  const admin = createAdminClient();
  // Propuesta y vídeos pendientes en una sola transacción con bloqueo (auditoría 01/12/2026): antes eran dos updates y,
  // si fallaba el de los vídeos, la acción decía que había ido bien. Comprueba también que sigue dentro.
  const { data: done, error } = await admin.rpc("remove_creator_from_campaign", { p_application: appId, p_actor: actorId, p_reason: reason });
  if (error) return { ok: false, error: dbErrorMessage(error, "No se ha podido dar de baja. Inténtalo de nuevo.") };
  const app = done as { campaign_id: string; creator_id: string };
  const { data: c } = await admin.from("campaigns").select("id, name, org_id").eq("id", app.campaign_id).maybeSingle();
  await logActivity(actorId, `application.removed_by_${by}`, "campaign", app.campaign_id, { application: appId, reason });
  if (c) {
    mailCreator(app.creator_id, () => ({ subject: `Baja en la campaña ${c.name}`, text: `Te han dado de baja de «${c.name}». Motivo: ${reason}. Los vídeos ya aprobados se mantienen.`, cta: { label: "Ver campañas", href: `${siteUrl()}/app/creador/campanas` } }), `application:${appId}`);
    if (by === "admin") await notifyOrg(c.org_id, `Ritmya ha dado de baja a un creador en ${c.name}`, `Ritmya ha dado de baja a un creador de «${c.name}». Motivo: ${reason}.`, `/app/artista/campanas/${c.id}?t=creadores`, { kind: "admin_decision" });
  }
  return { ok: true, info: "Creador dado de baja. Sus vídeos pendientes se han cerrado." };
}

/**
 * Aviso o penalización a un creador. La penalización (solo admin) resta dinero con motivo, en la misma transacción.
 * Los avisos cuentan 90 días; los admins reciben un solo email al cruzar el umbral de 3 (#40).
 */
export async function issueStrike(actorId: string, by: "org" | "admin", input: { creator_id: string; campaign_id?: string | null; kind: "warning" | "penalty"; reason: string; amount_cents?: number; request_id?: string | null }): Promise<Res & { count?: number; duplicate?: boolean }> {
  const admin = createAdminClient();
  if (input.kind === "penalty" && by !== "admin") return { ok: false, error: "Las penalizaciones económicas solo las pone Ritmya; tú puedes dar un aviso." };
  const cents = input.kind === "penalty" ? Math.abs(input.amount_cents ?? 0) : null;
  // Con request_id (formulario del admin), un doble envío de la misma penalización no resta dos veces.
  const { data, error } = await admin.rpc("issue_strike_once", { p_request_id: input.request_id ?? null, p_creator: input.creator_id, p_campaign: input.campaign_id ?? null, p_kind: input.kind, p_reason: input.reason, p_cents: cents, p_actor: actorId, p_by: by });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const { count, threshold_crossed, duplicate } = data as { count: number; threshold_crossed?: boolean; duplicate?: boolean };
  if (duplicate) return { ok: true, count, duplicate: true };
  mailCreator(
    input.creator_id,
    () =>
      input.kind === "warning"
        ? { subject: `Aviso en Ritmya (${count} de 3)`, text: `Has recibido un aviso: ${input.reason}. Con 3 avisos en 90 días revisamos tu cuenta y podemos suspenderla. Cumple los plazos y el brief para evitarlo.`, cta: { label: "Ver mi cuenta", href: `${siteUrl()}/app/creador/cuenta` } }
        : { subject: "Penalización aplicada", text: `Se ha aplicado una penalización de ${formatMoney(cents ?? 0)} en tu saldo. Motivo: ${input.reason}.`, cta: { label: "Ver mi cuenta", href: `${siteUrl()}/app/creador/cuenta` } },
    `creator:${input.creator_id}`,
  );
  if (threshold_crossed) {
    const { data: cr } = await admin.from("creators").select("display_name").eq("user_id", input.creator_id).maybeSingle();
    mailAdmins("3 avisos", { name: "Sistema", email: "noreply@ritmya.com" }, `${cr?.display_name ?? "El creador"} (${input.creator_id}) acumula ${count} avisos en 90 días. Revisa su ficha y decide si suspenderlo.`, `/app/admin/creadores/${input.creator_id}`);
  }
  return { ok: true, count };
}
