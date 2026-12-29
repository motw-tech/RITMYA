"use server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect, RedirectType } from "next/navigation";
import { after } from "next/server";
import { announceCampaign } from "@/lib/push/broadcast";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { ACTIVE_ORG_COOKIE, orgGuard, orgOwners, type OrgGuard } from "@/lib/orgs";
import { adminRecipients, contactNotificationMail, sendEmail, sendEmails, simpleMail } from "@/lib/email";
import { closeCampaign, decideApplication, extendCampaignBudget, reduceCampaignBudget, finishCampaign, issueStrike, orgFreeBalance, orgVideoDecisionBlocked, removeCreatorFromCampaign, reverseVideoApproval, reviewVideo, setCampaignPause } from "@/lib/campaign-flow";
import { briefProblem, campaignContentRow, campaignContentSchema, campaignDiff, campaignRulesProblems, durationProblem, endDateProblem, CHANGE_REQUEST_FIELDS, CAMPAIGN_LIMITS, FIELD_LABEL, firstIssue, firstProblem, formatsProblem, isTikTokPostUrl, normalizeUrl, SOUND_IS_POST } from "@/lib/campaign-form";
import { isShortTikTok, resolveFormatSounds, resolveSoundUrl } from "@/lib/scraping/short-links";
import { billingPublishProblem, orgBillingStatus, publishRulesProblem, sendToReviewProblem, SOUND_NOT_RESOLVED } from "@/lib/campaign-publish-rules";
import { campaignEditMode, canApproveCampaign, extendedDeadlineIso, isOverdue, overdueExit, memberCan, MIN_REVIEW_COMMENT, WARNING_REASONS, WARNING_REASONS_FOR_CREATOR } from "@/lib/campaign-rules";
import { madridDayEndIso } from "@/lib/dates";
import { BOOST_HELP, boostRequestProblem } from "@/lib/boost-code";
import { addCreatorNotice, pushCreatorNotice } from "@/lib/creator-notices";
import { createUserAsAdmin, ensureProfile } from "@/lib/admin-users";
import { CAMPAIGN_CPM_LIMITS, formatMoney } from "@/lib/pricing";
import { fromOrgGross, fromOrgPriceExact, orgInputToNet, orgPriceInputToNet, toOrgGross, toOrgPriceCpm } from "@/lib/economics";
import { eurAmountSchema, eurToCents } from "@/lib/money-input";
import { siteUrl } from "@/lib/env";
import { dbErrorMessage, logActivity, reportError } from "@/lib/db";
import { campaignServicePct } from "@/lib/campaign-service";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { spanishTaxIdError } from "@/lib/creator/fiscal";
import { fieldErrors } from "@/lib/validation";
import type { Json } from "@/lib/database.types";
import { getServicePrices } from "@/lib/config";
import { campaignServices, serviceFeesCents, servicesFromForm, servicesRow, type ServiceChoice } from "@/lib/campaign-services";

export interface Result {
  ok: boolean;
  error?: string;
  info?: string;
}
const fail = (error: string): Result => ({ ok: false, error });
const denied = (g: Extract<OrgGuard, { ok: false }>): Result => fail(g.error);

const log = (actorId: string, action: string, objectId: string, details?: Record<string, unknown>) => logActivity(actorId, action, "campaign", objectId, details);
const actorOf = (g: Extract<OrgGuard, { ok: true }>) => ({ id: g.s.userId, name: g.s.profile.full_name || g.s.email, email: g.s.email });
const uuid = z.string().uuid("Id no válido");

function refresh(campaignId?: string | null) {
  revalidatePath("/app/artista", "layout");
  if (campaignId) revalidatePath(`/app/admin/campanas/${campaignId}`);
  revalidatePath("/app/admin");
  revalidatePath("/app/creador", "layout");
}

async function mailAdmins(kind: string, from: { name: string; email: string }, message: string, href?: string) {
  const admins = await adminRecipients();
  if (admins.length) return sendEmail(contactNotificationMail(admins, { name: from.name, email: from.email, kind, message }, href));
  return Promise.resolve({ ok: false });
}

/*
 * Importes del artista (reunión del 06/11/2026): el panel enseña y recibe lo que paga la organización, con su % de
 * servicio dentro; por dentro (base de datos, saldos) todo va en neto. Lo que escribe se pasa a neto aquí, antes de
 * guardarlo o llamar a la base de datos (fromOrgGross).
 */
async function orgServicePct(orgId: string): Promise<number | null> {
  const { data, error } = await createAdminClient().from("organizations").select("service_pct").eq("id", orgId).maybeSingle();
  if (error || !data) {
    reportError("orgServicePct", error ?? new Error("Organización no encontrada"), { orgId });
    return null;
  }
  return Number(data.service_pct) || 0;
}
const NO_PCT = "No se han podido leer los datos de tu organización. Inténtalo de nuevo.";

/** % de servicio de una campaña ya creada (fijado al crearla, 05/12/2026); sin dato, el de la organización. */
async function campaignPct(campaignId: string | null | undefined, orgId: string): Promise<number | null> {
  if (!campaignId) return orgServicePct(orgId);
  try {
    return await campaignServicePct(campaignId, async () => {
      const pct = await orgServicePct(orgId);
      if (pct == null) throw new Error("org");
      return pct;
    });
  } catch {
    return null;
  }
}

type CampaignMoney = { budget_cents: number | null; cpm_eur: number | null; suggested_min_cents: number | null; suggested_max_cents: number | null };
/**
 * Importes del formulario de campaña (en bruto) a neto. `current` = la campaña guardada: lo que no se ha tocado se
 * conserva tal cual (sin el redondeo de ida y vuelta). Error si el CPM neto queda por debajo del mínimo de la base de datos.
 */
function campaignMoneyToNet<T extends CampaignMoney>(row: T, pct: number, current?: Partial<CampaignMoney>): { row: T } | { error: string; field: string } {
  const net = {
    ...row,
    budget_cents: orgInputToNet(row.budget_cents, current?.budget_cents, pct),
    // El CPM no lo elige el artista (reunión del 07/11/2026): lo fija Ritmya al revisar la campaña. Se conserva el guardado.
    cpm_eur: current?.cpm_eur ?? null,
    // Mínimo y máximo por vídeo son precios: el del creador ÷ (1 − % de servicio) (docs/precios-y-comisiones.md).
    suggested_min_cents: orgPriceInputToNet(row.suggested_min_cents, current?.suggested_min_cents, pct),
    suggested_max_cents: orgPriceInputToNet(row.suggested_max_cents, current?.suggested_max_cents, pct),
  };
  if (net.cpm_eur != null && net.cpm_eur < CAMPAIGN_CPM_LIMITS.min) {
    const min = toOrgPriceCpm(CAMPAIGN_CPM_LIMITS.min, pct) ?? CAMPAIGN_CPM_LIMITS.min;
    return { error: `CPM: mínimo ${formatMoney(Math.ceil(min * 100))} por 1.000 views`, field: "cpm_eur" };
  }
  return { row: net };
}

/* ---------- Organización activa (#147) ---------- */
export async function setActiveOrg(orgId: string): Promise<Result> {
  const s = await requireRole("artist");
  if (!uuid.safeParse(orgId).success) return fail("Organización no válida.");
  // Cambiar de organización no actúa sobre ella: basta con ser miembro activo. assertMember rechaza las cuentas que
  // Ritmya no ha aceptado, y esas se pueden ver aunque no actuar (como las pausadas).
  const { data: m } = await createAdminClient().from("organization_members").select("org_id").eq("user_id", s.userId).eq("org_id", orgId).eq("status", "active").maybeSingle();
  if (!m) return fail("No perteneces a esta organización.");
  (await cookies()).set(ACTIVE_ORG_COOKIE, orgId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/app/artista", maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/app/artista", "layout");
  return { ok: true };
}

/* ---------- Campañas: aprobar y comentar ---------- */

/** Aprobar la campaña que ha preparado Ritmya (solo desde «Esperando aprobación», #46) o guardar un comentario. */
export async function decideCampaign(input: { campaign_id: string; decision: "approve" | "note"; note?: string }): Promise<Result> {
  const p = z.object({ campaign_id: uuid, decision: z.enum(["approve", "note"]), note: z.string().trim().max(CAMPAIGN_LIMITS.note, `Comentario: máximo ${CAMPAIGN_LIMITS.note} caracteres`).optional() }).safeParse(input);
  if (!p.success) return fail(firstIssue(p.error, "Datos no válidos."));
  const g = await orgGuard({ campaignId: p.data.campaign_id });
  if (!g.ok) return denied(g);
  const admin = createAdminClient();
  const { data: c } = await admin.from("campaigns").select("id, org_id, name, status, org_note, budget_cents, service_fee_cents, kind, sound_url, artist_name, song_title").eq("id", p.data.campaign_id).maybeSingle();
  if (!c) return fail("Campaña no encontrada.");
  const note = p.data.note?.trim() ?? "";
  const noteChanged = p.data.note !== undefined && note !== (c.org_note ?? "");
  const now = new Date().toISOString();
  let info: string | undefined;
  if (p.data.decision === "approve") {
    const no = canApproveCampaign(c.status);
    if (no) return fail(no);
    // Una organización sin aceptar no publica campañas por su cuenta (tampoco las que prepara Ritmya): las publica el
    // admin o la organización cuando Ritmya acepte su cuenta (decisiones del 07/11/2026).
    const { data: orgRow } = await admin.from("organizations").select("review_status").eq("id", c.org_id).maybeSingle();
    if (orgRow && orgRow.review_status !== "approved") return fail("Vuestra cuenta está pendiente de revisión: podréis aprobar campañas en cuanto Ritmya la acepte. Si corre prisa, escríbenos y la publicamos nosotros.");
    // Aprobar una campaña con bolsa reserva saldo de la organización: como «Ampliar bolsa», solo el responsable.
    if (c.budget_cents != null && !memberCan(g.member.role, "money")) return fail("Esta campaña tiene presupuesto y aprobarla reserva saldo: la aprueba el responsable de la organización.");
    // Los servicios contratados se cobran al saldo al aprobarla (campaigns_charge_service_fee): también solo el responsable,
    // como al contratarlos (SERVICES_OWNER_ONLY).
    if ((c.service_fee_cents ?? 0) > 0 && !memberCan(g.member.role, "money")) return fail("Aprobar esta campaña cobra a vuestro saldo los servicios de Ritmya: la aprueba el responsable de la organización.");
    // Sound de TikTok, artista, canción y presupuesto mínimo (A4 de la auditoría de Joan).
    const badRules = await publishRulesProblem(c);
    if (badRules) return fail(`${badRules} Edita la campaña antes de aprobarla.`);
    // Pregunta 4 de Codex: datos fiscales, o dentro de los 7 días desde el alta.
    const badBilling = await billingPublishProblem(c.org_id, "org");
    if (badBilling) return fail(badBilling);
    const { data: rows, error } = await admin.from("campaigns").update({ status: "approved", org_decided_by: g.s.userId, org_decided_at: now, ...(p.data.note !== undefined ? { org_note: note || null } : {}) }).eq("id", c.id).eq("status", "pending_approval").select("id");
    // Sin saldo para los servicios: el mensaje de la base de datos es para el admin (saldo en neto, «sube su crédito»).
    if (error?.hint === "insufficient_balance") return fail(`No hay saldo suficiente para los servicios de Ritmya de esta campaña (${formatMoney(c.service_fee_cents ?? 0)}). Añade saldo en «Saldo y facturas» y vuelve a aprobarla.`);
    if (error) return fail(dbErrorMessage(error));
    if (!rows?.length) return fail("La campaña acaba de cambiar. Recarga la página.");
    await log(g.s.userId, "campaign.org_approve", c.id, { note: noteChanged ? note : undefined });
    // Notificación a todos los creadores aprobados (21/11/2026).
    after(() => announceCampaign(c.id));
    if (c.budget_cents != null) {
      // Margen = saldo libre + crédito permitido, igual que al aprobar vídeos y al ampliar la bolsa.
      // La campaña ya está aprobada: si no se puede leer el saldo libre, no se avisa (en lugar de comparar con 0 €).
      const [free, { data: org }] = await Promise.all([orgFreeBalance(c.org_id).catch(() => null), admin.from("organizations").select("credit_limit_cents, service_pct").eq("id", c.org_id).maybeSingle()]);
      const credit = org?.credit_limit_cents ?? 0;
      if (free != null && free + credit < 0) info = `El presupuesto de esta campaña (${formatMoney(toOrgGross(c.budget_cents, await campaignServicePct(c.id, org?.service_pct)))}) supera tu saldo libre${credit ? " y el crédito permitido" : ""}: la diferencia queda pendiente de ingresar (tu saldo quedará en negativo).`;
    }
    await mailAdmins("campaña aprobada", { name: g.s.profile.full_name ?? g.s.email, email: g.s.email }, `«${c.name}» aprobada por la organización.${noteChanged && note ? `\n\nComentario: ${note}` : ""}`, `/app/admin/campanas/${c.id}`);
    refresh(c.id);
    return { ok: true, info: `Campaña aprobada. Los creadores ya pueden apuntarse.${info ? ` ${info}` : ""}` };
  }
  if (c.status === "finished" || c.status === "cancelled") return fail("La campaña está cerrada.");
  if (!noteChanged) return { ok: true, info: "No has cambiado nada." };
  const { error } = await admin.from("campaigns").update({ org_note: note || null }).eq("id", c.id);
  if (error) return fail(dbErrorMessage(error));
  await log(g.s.userId, "campaign.org_note", c.id, { note });
  // Ritmya se entera de cada comentario nuevo (#150).
  const r = await mailAdmins("comentario de campaña", { name: g.s.profile.full_name ?? g.s.email, email: g.s.email }, `«${c.name}»: ${note || "(comentario borrado)"}\n\n${siteUrl()}/app/admin/campanas/${c.id}`, `/app/admin/campanas/${c.id}`);
  refresh(c.id);
  return { ok: true, info: r.ok ? "Guardado y enviado a Ritmya." : "Guardado. Ritmya lo verá en la campaña." };
}

/** Cancelar con motivo (#47): solo el responsable (cierra compromisos de dinero). */
export async function cancelCampaignOrg(input: { campaign_id: string; reason: string }): Promise<Result> {
  const p = z.object({ campaign_id: uuid, reason: z.string().trim().min(5, "Escribe el motivo (mínimo 5 caracteres): lo verán los creadores.").max(500, "Motivo: máximo 500 caracteres") }).safeParse(input);
  if (!p.success) return fail(firstIssue(p.error));
  const g = await orgGuard({ campaignId: p.data.campaign_id }, "money");
  if (!g.ok) return denied(g);
  const r = await closeCampaign(actorOf(g), "org", p.data.campaign_id, p.data.reason);
  if (!r.ok) return fail(r.error ?? "Error");
  refresh(p.data.campaign_id);
  return r;
}

/** Terminar antes de la fecha de fin (#F3): solo el responsable. Mismos efectos que el admin o la tarea diaria. */
export async function finishCampaignOrg(input: { campaign_id: string }): Promise<Result> {
  const p = z.object({ campaign_id: uuid }).safeParse(input);
  if (!p.success) return fail("Datos no válidos.");
  const g = await orgGuard({ campaignId: p.data.campaign_id }, "money");
  if (!g.ok) return denied(g);
  const r = await finishCampaign(actorOf(g), p.data.campaign_id);
  if (!r.ok) return fail(r.error ?? "Error");
  refresh(p.data.campaign_id);
  return r;
}

/** Pausar o reanudar (#145). */
export async function pauseCampaignOrg(input: { campaign_id: string; pause: boolean }): Promise<Result> {
  const p = z.object({ campaign_id: uuid, pause: z.boolean() }).safeParse(input);
  if (!p.success) return fail("Datos no válidos.");
  const g = await orgGuard({ campaignId: p.data.campaign_id });
  if (!g.ok) return denied(g);
  const r = await setCampaignPause(actorOf(g), "org", p.data.campaign_id, p.data.pause);
  if (!r.ok) return fail(r.error ?? "Error");
  refresh(p.data.campaign_id);
  return r;
}

/* ---------- Bolsa (#48) ---------- */
export async function extendBudgetOrg(input: { campaign_id: string; amount_eur: number; note?: string; request_id?: string; extend_days?: number }): Promise<Result> {
  const p = z.object({ campaign_id: uuid, amount_eur: z.number({ error: "Indica el importe en euros" }).int("En euros enteros").min(1, "Mínimo 1 €").max(1_000_000, "Importe demasiado alto"), note: z.string().trim().max(500, "Nota: máximo 500 caracteres").optional(), request_id: uuid.optional(), extend_days: z.union([z.literal(0), z.literal(7), z.literal(14)], { error: "Alarga la fecha 7 o 14 días, o déjala igual." }).default(0) }).safeParse(input);
  if (!p.success) return fail(firstIssue(p.error));
  const g = await orgGuard({ campaignId: p.data.campaign_id }, "money");
  if (!g.ok) return denied(g);
  // El artista escribe la ampliación en bruto (con el % de la campaña dentro): la bolsa se amplía en neto.
  const pct = await campaignPct(p.data.campaign_id, g.orgId);
  if (pct == null) return fail(NO_PCT);
  const r = await extendCampaignBudget(actorOf(g), p.data.campaign_id, fromOrgGross(p.data.amount_eur * 100, pct), p.data.note, p.data.request_id, p.data.extend_days);
  if (!r.ok) return fail(r.error ?? "Error");
  refresh(p.data.campaign_id);
  return r;
}

/**
 * Bajar el presupuesto o pasar parte a otra campaña de la organización (A10 de la auditoría de Joan, 06/12/2026). El
 * artista escribe lo que quita en bruto (con el % de la campaña dentro); se quita en neto. `expected_budget_gross_cents`: el
 * presupuesto que veía (en bruto, el mismo que enseña la página: el neto no viaja al navegador porque con los dos se
 * deduciría el % de servicio; auditoría post-Joan), para no aplicar dos veces un doble envío. Una campaña normal no baja del mínimo de
 * Parámetros (min_budget_eur, en bruto); las de macroinfluencers no tienen mínimo. La base de datos no deja bajar de
 * lo gastado o comprometido.
 */
export async function reduceBudgetOrg(input: { campaign_id: string; amount_eur: number; expected_budget_gross_cents: number; to_campaign_id?: string | null; note?: string }): Promise<Result> {
  const p = z
    .object({
      campaign_id: uuid,
      amount_eur: z.number({ error: "Indica cuánto quieres quitar en euros" }).int("En euros enteros").min(1, "Mínimo 1 €").max(1_000_000, "Importe demasiado alto"),
      expected_budget_gross_cents: z.number().int().min(0),
      to_campaign_id: uuid.nullish(),
      note: z.string().trim().max(500, "Nota: máximo 500 caracteres").optional(),
    })
    .safeParse(input);
  if (!p.success) return fail(firstIssue(p.error));
  const g = await orgGuard({ campaignId: p.data.campaign_id }, "money");
  if (!g.ok) return denied(g);
  const pct = await campaignPct(p.data.campaign_id, g.orgId);
  if (pct == null) return fail(NO_PCT);
  const admin = createAdminClient();
  const { data: c } = await admin.from("campaigns").select("kind, budget_cents").eq("id", p.data.campaign_id).maybeSingle();
  if (!c || c.budget_cents == null) return fail("Esta campaña no tiene presupuesto.");
  // El que veía, en bruto; a la base de datos va el neto leído aquí (que vuelve a comprobar con la fila bloqueada).
  if (toOrgGross(c.budget_cents, pct) !== p.data.expected_budget_gross_cents) return fail("El presupuesto de la campaña acaba de cambiar. Recarga la página y vuelve a intentarlo.");
  const net = fromOrgGross(p.data.amount_eur * 100, pct);
  const minEur = c.kind === "macro" ? 0 : (await getCampaignFlow()).min_budget_eur;
  if (minEur > 0 && toOrgGross(c.budget_cents - net, pct) < minEur * 100) {
    return fail(`Una campaña no puede bajar de ${formatMoney(minEur * 100)} de presupuesto. Si te sobra, termínala o pásalo a otra campaña con menos.`);
  }
  const r = await reduceCampaignBudget(actorOf(g), p.data.campaign_id, net, c.budget_cents, p.data.to_campaign_id ?? null, p.data.note);
  if (!r.ok) return fail(r.error ?? "Error");
  refresh(p.data.campaign_id);
  if (p.data.to_campaign_id) refresh(p.data.to_campaign_id);
  return r;
}

export async function cancelBudgetRequestOrg(requestId: string): Promise<Result> {
  if (!uuid.safeParse(requestId).success) return fail("No encontrada.");
  const admin = createAdminClient();
  const { data: r } = await admin.from("campaign_budget_requests").select("campaign_id").eq("id", requestId).maybeSingle();
  if (!r) return fail("No encontrada.");
  const g = await orgGuard({ campaignId: r.campaign_id }, "money");
  if (!g.ok) return denied(g);
  const { error } = await admin.rpc("cancel_budget_request", { p_request: requestId, p_actor: g.s.userId });
  if (error) return fail(dbErrorMessage(error));
  refresh(r.campaign_id);
  return { ok: true, info: "Ampliación anulada." };
}

/* ---------- Crear y editar campañas (#144) ---------- */
export interface CampaignFormState {
  ok?: boolean;
  error?: string;
  info?: string;
  /** Error de cada campo (ruta de zod), para marcarlo junto al campo (CampaignFields). */
  fieldErrors?: Record<string, string>;
}

/** Propuesta de campaña nueva: queda «En revisión» hasta que Ritmya la apruebe (los creadores no la ven). */
const BUDGET_OWNER_ONLY = "El presupuesto reserva saldo de la organización: lo fija o lo cambia el responsable. Deja el campo vacío y pídeselo.";
/** Etiquetas de los cambios de servicios (aviso a Ritmya al reenviar una campaña). */
const SERVICE_FIELD_LABEL: Record<string, string> = { selection_mode: "Elegir los creadores", review_mode: "Gestionar las aprobaciones", trend_by_ritmya: "Crear el trend", service_fee_cents: "Cuota de servicios" };
/** Los servicios de Ritmya se cobran al saldo al publicar la campaña: como la bolsa, solo el responsable. */
const SERVICES_OWNER_ONLY = "Los servicios de Ritmya se cobran a vuestro saldo al publicar la campaña: los contrata o los cambia el responsable. Déjalos como estaban y pídeselo.";

/**
 * Servicios elegidos con su cuota (reunión del 06/11/2026): se cobran aparte de la bolsa, una vez, al publicar.
 * `grossBudgetEur`: la bolsa como la escribe el artista (en bruto). Si los servicios y la bolsa no cambian respecto a la
 * campaña guardada, se conserva la cuota guardada (un cambio de precios en Parámetros no la toca).
 */
async function campaignServicesRow(choice: ServiceChoice, grossBudgetEur: number | null | undefined, current?: { selection_mode: string; review_mode: string; trend_by_ritmya: boolean; service_fee_cents: number; service_fees: Json; budget_cents: number | null }, currentBudgetNet?: number | null) {
  const row = servicesRow(choice);
  if (current) {
    const was = campaignServices(current);
    const same = was.select === choice.select && was.trend === choice.trend && was.review === choice.review && !!was.all === !!choice.all;
    // La cuota de «elegir creadores» depende de la bolsa: solo se conserva si la bolsa tampoco cambia.
    if (same && (!choice.select || choice.all || currentBudgetNet === current.budget_cents)) return { ...row, service_fee_cents: current.service_fee_cents, service_fees: current.service_fees };
  }
  const fees = serviceFeesCents(await getServicePrices(), choice, grossBudgetEur != null ? Math.round(grossBudgetEur * 100) : null);
  const { total, ...detail } = fees;
  return { ...row, service_fee_cents: total, service_fees: detail as Json };
}

/** A4b: sin presupuesto no se envía a revisión, y el presupuesto lo fija el responsable. */
const BUDGET_REQUIRED_OWNER = "El presupuesto es obligatorio para enviar la campaña y lo fija el responsable de la organización: pídeselo.";
/** L-C4: el mismo mensaje que al publicar (billingPublishProblem). */
const BILLING_UNREADABLE = "No se ha podido comprobar la facturación de la organización. Inténtalo de nuevo.";

/** El CPM fija lo que cobra cada creador (mueve dinero): como la bolsa, solo el responsable. */
const CPM_OWNER_ONLY = "El CPM fija lo que cobra cada creador: lo pone o lo cambia el responsable de la organización. Déjalo como estaba y pídeselo.";

export async function createCampaignOrg(_prev: CampaignFormState, formData: FormData): Promise<CampaignFormState> {
  const raw = Object.fromEntries(formData);
  const orgId = uuid.safeParse(raw.org_id);
  if (!orgId.success) return { error: "Organización no válida." };
  const g = await orgGuard({ orgId: orgId.data });
  if (!g.ok) return { error: g.error };
  // Hasta que Ritmya acepte la cuenta no se envían campañas (como dicen el registro y los términos).
  const { data: rev } = await createAdminClient().from("organizations").select("review_status").eq("id", orgId.data).maybeSingle();
  if (rev?.review_status !== "approved") return { error: "Estamos revisando tu cuenta: podrás enviar campañas en cuanto la aceptemos. Te avisamos por email." };
  // A17: 7 días desde el alta para rellenar los datos fiscales; pasado el plazo, sin ellos no se crean campañas. Si no se
  // puede leer, no se crea (L-C4), con el mismo mensaje que al publicar.
  const billing = await orgBillingStatus(orgId.data).catch(() => null);
  if (!billing) return { error: BILLING_UNREADABLE };
  if (!billing.fiscal && billing.fiscal_overdue) return { error: "Ha pasado el plazo para completar vuestros datos fiscales: rellénalos en «Organización» para poder crear campañas." };
  const p = campaignContentSchema.safeParse(raw);
  if (!p.success) return { error: firstIssue(p.error), fieldErrors: fieldErrors(p.error) };
  // La bolsa reserva saldo de la organización: la fija el responsable (como «Ampliar bolsa»).
  if (p.data.budget_eur != null && !memberCan(g.member.role, "money")) return { error: BUDGET_OWNER_ONLY, fieldErrors: { budget_eur: BUDGET_OWNER_ONLY } };
  if (p.data.cpm_eur != null && !memberCan(g.member.role, "money")) return { error: CPM_OWNER_ONLY, fieldErrors: { cpm_eur: CPM_OWNER_ONLY } };
  const services = servicesFromForm(raw);
  if ((services.select || services.trend || services.review) && !memberCan(g.member.role, "money")) return { error: SERVICES_OWNER_ONLY, fieldErrors: { services: SERVICES_OWNER_ONLY } };
  const pastEnd = endDateProblem(p.data.end_date) ?? durationProblem(p.data.start_date, p.data.end_date);
  if (pastEnd) return { error: pastEnd, fieldErrors: { end_date: pastEnd } };
  // Formatos (13/11/2026): al menos uno. El CPM de cada formato lo fija Ritmya al publicarla.
  const noFormats = formatsProblem(p.data.formats);
  if (noFormats) return { error: noFormats, fieldErrors: { formats: noFormats } };
  // Sound de TikTok, artista, canción y presupuesto mínimo (A4 de la auditoría de Joan). El presupuesto es obligatorio
  // para enviarla a revisión (A4b): quien no puede fijarlo se lo pide al responsable. La fecha no: al publicarla, sin
  // fecha, se pone inicio = hoy y fin = un mes después (campaigns_one_month).
  if (p.data.budget_eur == null && !memberCan(g.member.role, "money")) return { error: BUDGET_REQUIRED_OWNER, fieldErrors: { budget_eur: BUDGET_REQUIRED_OWNER } };
  const flow = await getCampaignFlow();
  const rules = campaignRulesProblems(p.data, { minBudgetEur: flow.min_budget_eur, requireBudget: true });
  if (firstProblem(rules)) return { error: firstProblem(rules)!, fieldErrors: rules };
  // El enlace corto del sound se guarda ya abierto (A13); si TikTok no responde, se guarda tal cual y se avisa.
  p.data.sound_url = (await resolveSoundUrl(p.data.sound_url)) || undefined;
  if (isTikTokPostUrl(p.data.sound_url)) return { error: SOUND_IS_POST, fieldErrors: { sound_url: SOUND_IS_POST } };
  const sounds = await resolveFormatSounds(p.data.format_briefs, isTikTokPostUrl);
  if (sounds.post) return { error: SOUND_IS_POST, fieldErrors: { format_briefs: SOUND_IS_POST } };
  p.data.format_briefs = sounds.briefs;
  const soundShort = !!p.data.sound_url && isShortTikTok(p.data.sound_url);
  // Sin brief no se envía a revisión (#F12), salvo con «Creadme el trend» (el brief lo escribe Ritmya).
  const noBrief = briefProblem(p.data.brief, { trendByRitmya: services.trend });
  if (noBrief) return { error: noBrief, fieldErrors: { brief: noBrief } };
  const admin = createAdminClient();
  const now = new Date().toISOString();
  // Bolsa, CPM y orientación llegan en bruto: se guardan en neto.
  const pct = await orgServicePct(g.orgId);
  if (pct == null) return { error: NO_PCT };
  const net = campaignMoneyToNet(campaignContentRow(p.data), pct);
  if ("error" in net) return { error: net.error, fieldErrors: { [net.field]: net.error } };
  const row = net.row;
  const notReady = sendToReviewProblem({ budgetNetCents: row.budget_cents }, pct, flow.min_budget_eur);
  if (notReady) return { error: notReady.error, fieldErrors: { [notReady.field]: notReady.error } };
  const svc = await campaignServicesRow(services, p.data.budget_eur);
  const { data, error } = await admin
    .from("campaigns")
    .insert({ ...row, ...svc, max_videos_per_creator: 1, org_id: g.orgId, status: "pending_review", platform_pct: 0, creator_pct: 0, created_by: g.s.userId, submitted_by: g.s.userId, submitted_at: now })
    .select("id")
    .single();
  if (error || !data) return { error: dbErrorMessage(error, "No se pudo crear la campaña.") };
  await log(g.s.userId, "campaign.org_create", data.id, { org_id: g.orgId, budget_cents: row.budget_cents, service_fee_cents: svc.service_fee_cents, service_fees: svc.service_fees });
  const { data: org } = await admin.from("organizations").select("name").eq("id", g.orgId).maybeSingle();
  await mailAdmins("campaña propuesta", { name: g.s.profile.full_name ?? g.s.email, email: g.s.email }, `${org?.name ?? "Una organización"} propone la campaña «${row.name}»${row.budget_cents != null ? ` con un presupuesto de ${formatMoney(row.budget_cents)}` : ""}${svc.service_fee_cents ? ` y servicios de Ritmya por ${formatMoney(svc.service_fee_cents)}` : ""}${services.trend ? " (Ritmya tiene que crear el trend)" : ""}. Revísala en la bandeja del admin.\n\n${siteUrl()}/app/admin/campanas/${data.id}`, `/app/admin/campanas/${data.id}`);
  refresh(data.id);
  // Sustituye al asistente en el historial: volver desde la campaña creada no lleva a un formulario vacío (y a crearla
  // dos veces). Revisión de la app, 11/12/2026.
  redirect(`/app/artista/campanas/${data.id}?creada=1${soundShort ? "&sound=corto" : ""}`, RedirectType.replace);
}

/**
 * Editar: antes de publicarse se guarda y vuelve a revisión de Ritmya; publicada, se envía una propuesta de
 * cambios (una por campaña) que Ritmya aprueba. La bolsa de una campaña publicada se cambia con «Ampliar bolsa».
 */
export async function updateCampaignOrg(_prev: CampaignFormState, formData: FormData): Promise<CampaignFormState> {
  const raw = Object.fromEntries(formData);
  const id = uuid.safeParse(raw.id);
  if (!id.success) return { error: "Campaña no válida." };
  const g = await orgGuard({ campaignId: id.data });
  if (!g.ok) return { error: g.error };
  const admin = createAdminClient();
  const { data: c } = await admin.from("campaigns").select("*").eq("id", id.data).maybeSingle();
  if (!c) return { error: "Campaña no encontrada." };
  const mode = campaignEditMode(c.status);
  if (!mode) return { error: "Esta campaña está cerrada: ya no se puede cambiar." };
  // En una campaña publicada la bolsa no viaja en el formulario: se conserva la actual.
  // (Una bolsa antigua de 0 € no bloquea la propuesta de cambios: en este modo la bolsa no se compara.)
  // El formulario va en bruto (con el % de la campaña dentro); se guarda en neto. Lo que no se ha tocado se conserva
  // tal cual (campaignMoneyToNet compara con la campaña guardada).
  const pct = await campaignPct(c.id, c.org_id);
  if (pct == null) return { error: NO_PCT };
  const p = campaignContentSchema.safeParse(mode === "request" ? { ...raw, budget_eur: c.budget_cents ? toOrgGross(c.budget_cents, pct) / 100 : "" } : raw);
  if (!p.success) return { error: firstIssue(p.error), fieldErrors: fieldErrors(p.error) };
  const pastEnd = endDateProblem(p.data.end_date, c.end_date) ?? (p.data.end_date !== c.end_date || p.data.start_date !== c.start_date ? durationProblem(p.data.start_date, p.data.end_date, c.kind) : null);
  if (pastEnd) return { error: pastEnd, fieldErrors: { end_date: pastEnd } };
  const noFormats = formatsProblem(p.data.formats, c.formats ?? []);
  if (noFormats) return { error: noFormats, fieldErrors: { formats: noFormats } };
  // A4: las mismas reglas que al crearla, solo en lo que se cambia (una campaña antigua puede corregir otros datos).
  if (c.kind !== "macro") {
    const previousBudget = c.budget_cents ? toOrgGross(c.budget_cents, pct) / 100 : null;
    const rules = campaignRulesProblems(p.data, {
      minBudgetEur: (await getCampaignFlow()).min_budget_eur,
      requireBudget: mode === "direct" && memberCan(g.member.role, "money"),
      previous: { sound_url: c.sound_url, artist_name: c.artist_name, song_title: c.song_title, budget_eur: previousBudget },
    });
    if (firstProblem(rules)) return { error: firstProblem(rules)!, fieldErrors: rules };
  }
  let soundShort = false;
  if (p.data.sound_url && p.data.sound_url !== c.sound_url) {
    p.data.sound_url = (await resolveSoundUrl(p.data.sound_url)) || undefined;
    if (isTikTokPostUrl(p.data.sound_url)) return { error: SOUND_IS_POST, fieldErrors: { sound_url: SOUND_IS_POST } };
    soundShort = !!p.data.sound_url && isShortTikTok(p.data.sound_url);
  }
  const sounds = await resolveFormatSounds(p.data.format_briefs, isTikTokPostUrl);
  if (sounds.post) return { error: SOUND_IS_POST, fieldErrors: { format_briefs: SOUND_IS_POST } };
  p.data.format_briefs = sounds.briefs;
  const soundNote = soundShort ? ` ${SOUND_NOT_RESOLVED}` : "";
  const net = campaignMoneyToNet(campaignContentRow(p.data), pct, c);
  if ("error" in net) return { error: net.error, fieldErrors: { [net.field]: net.error } };
  // El máximo de vídeos por creador no está en el formulario del artista (las campañas nuevas nacen con 1): al editar
  // se conserva el de la campaña. Antes se forzaba a 1 y una campaña antigua con 3 lo «cambiaba» sin que nadie lo tocara.
  const next = { ...net.row, max_videos_per_creator: c.max_videos_per_creator };
  const note = typeof raw.change_note === "string" ? raw.change_note.trim().slice(0, 1000) : "";
  const who = { name: g.s.profile.full_name ?? g.s.email, email: g.s.email };
  const now = new Date().toISOString();

  if (mode === "direct") {
    // Servicios de Ritmya (solo antes de publicarse: la cuota se cobra al publicar).
    const services = servicesFromForm(raw);
    const svc = await campaignServicesRow(services, p.data.budget_eur, c, next.budget_cents);
    // Vuelve a revisión: con brief (#F12), salvo con «Creadme el trend». Las propuestas de cambios de campañas ya
    // publicadas no lo exigen.
    const noBrief = briefProblem(next.brief, { trendByRitmya: services.trend });
    if (noBrief) return { error: noBrief, fieldErrors: { brief: noBrief } };
    // A4b: vuelve a revisión, así que también con presupuesto (mínimo de Parámetros).
    if (c.kind !== "macro") {
      if (next.budget_cents == null && !memberCan(g.member.role, "money")) return { error: BUDGET_REQUIRED_OWNER, fieldErrors: { budget_eur: BUDGET_REQUIRED_OWNER } };
      const notReady = sendToReviewProblem({ budgetNetCents: next.budget_cents }, pct, (await getCampaignFlow()).min_budget_eur);
      if (notReady) return { error: notReady.error, fieldErrors: { [notReady.field]: notReady.error } };
    }
    const changes = { ...campaignDiff(c, next, [...CHANGE_REQUEST_FIELDS, "budget_cents"] as const), ...campaignDiff(c, svc, ["selection_mode", "review_mode", "trend_by_ritmya", "service_fee_cents"] as const) };
    if ("budget_cents" in changes && !memberCan(g.member.role, "money")) return { error: BUDGET_OWNER_ONLY, fieldErrors: { budget_eur: BUDGET_OWNER_ONLY } };
    if (("selection_mode" in changes || "review_mode" in changes || "trend_by_ritmya" in changes) && !memberCan(g.member.role, "money")) return { error: SERVICES_OWNER_ONLY, fieldErrors: { services: SERVICES_OWNER_ONLY } };
    if ("cpm_eur" in changes && !memberCan(g.member.role, "money")) return { error: CPM_OWNER_ONLY, fieldErrors: { cpm_eur: CPM_OWNER_ONLY } };
    // Sin cambios no se toca nada: ni se devuelve a revisión una campaña que espera tu aprobación ni se avisa a
    // Ritmya. Solo se reenvía sin cambios una campaña que Ritmya devolvió con nota (review_note).
    if (!Object.keys(changes).length && (c.status === "pending_approval" || (c.status === "pending_review" && !c.review_note))) return { ok: true, info: "No has cambiado nada." };
    const { data: rows, error } = await admin
      .from("campaigns")
      .update({ ...next, ...svc, status: "pending_review", review_note: null, submitted_by: g.s.userId, submitted_at: now })
      .eq("id", c.id)
      .in("status", ["pending_review", "pending_approval"])
      .select("id");
    if (error) return { error: dbErrorMessage(error) };
    if (!rows?.length) return { error: "La campaña acaba de cambiar de estado. Recarga la página." };
    await log(g.s.userId, "campaign.org_update", c.id, { changes, from: c.status });
    await mailAdmins("campaña editada", who, `«${next.name}» editada por la organización: vuelve a revisión.\nCambios: ${Object.keys(changes).map((k) => FIELD_LABEL[k as keyof typeof FIELD_LABEL] ?? SERVICE_FIELD_LABEL[k] ?? k).join(", ") || "ninguno (reenvío)"}\n\n${siteUrl()}/app/admin/campanas/${c.id}`, `/app/admin/campanas/${c.id}`);
    refresh(c.id);
    return { ok: true, info: `Guardado. Ritmya la revisa antes de publicarla; te avisamos por email.${soundNote}` };
  }

  const changes = campaignDiff(c, next, CHANGE_REQUEST_FIELDS);
  if (!Object.keys(changes).length) return { ok: true, info: "No has cambiado nada." };
  if ("cpm_eur" in changes && !memberCan(g.member.role, "money")) return { error: CPM_OWNER_ONLY, fieldErrors: { cpm_eur: CPM_OWNER_ONLY } };
  // La propuesta nueva sustituye a la pendiente (índice único: una sola abierta por campaña). Si no se puede guardar
  // la nueva, la anterior se restaura: nunca te quedas sin ninguna.
  const { data: replaced } = await admin.from("campaign_change_requests").update({ status: "cancelled", admin_note: "Sustituida por una propuesta nueva" }).eq("campaign_id", c.id).eq("status", "pending").select("id");
  const { error } = await admin.from("campaign_change_requests").insert({ campaign_id: c.id, org_id: c.org_id, changes: changes as unknown as Json, note: note || null, requested_by: g.s.userId });
  if (error) {
    if (replaced?.length) await admin.from("campaign_change_requests").update({ status: "pending", admin_note: null }).in("id", replaced.map((x) => x.id)).eq("status", "cancelled");
    return { error: dbErrorMessage(error) };
  }
  await log(g.s.userId, "campaign.change_requested", c.id, { changes });
  await mailAdmins("cambios de campaña", who, `«${c.name}»: piden cambiar ${Object.keys(changes).map((k) => FIELD_LABEL[k as keyof typeof FIELD_LABEL]).join(", ")}.${note ? `\n\n${note}` : ""}\n\nApruébalos en la bandeja del admin.`, `/app/admin/campanas/${c.id}`);
  refresh(c.id);
  return { ok: true, info: `Cambios enviados a Ritmya. Se aplicarán cuando los apruebe; mientras, los creadores ven la versión actual.${soundNote}` };
}

export async function cancelChangeRequestOrg(requestId: string): Promise<Result> {
  if (!uuid.safeParse(requestId).success) return fail("No encontrada.");
  const admin = createAdminClient();
  const { data: r } = await admin.from("campaign_change_requests").select("campaign_id").eq("id", requestId).maybeSingle();
  if (!r) return fail("No encontrada.");
  const g = await orgGuard({ campaignId: r.campaign_id });
  if (!g.ok) return denied(g);
  const { data: rows, error } = await admin.from("campaign_change_requests").update({ status: "cancelled", decided_by: g.s.userId, decided_at: new Date().toISOString() }).eq("id", requestId).eq("status", "pending").select("id");
  if (error) return fail(dbErrorMessage(error));
  refresh(r.campaign_id);
  if (!rows?.length) return fail("Ritmya ya ha decidido esta propuesta. Recarga la página para ver cómo ha quedado.");
  return { ok: true, info: "Propuesta de cambios retirada." };
}

/* ---------- Datos de la organización (#148, #254) ---------- */
/**
 * Enlace de la organización. Un «@usuario» suelto no es un enlace (antes quedaba como https://@usuario): en Instagram y
 * TikTok se convierte en el enlace del perfil; en el resto se pide el enlace completo.
 */
const orgUrl = (label: string, profile?: (handle: string) => string) =>
  z.preprocess(
    (v) => (typeof v === "string" && /^@[\w.]{1,60}$/.test(v.trim()) && profile ? profile(v.trim().slice(1)) : normalizeUrl(v)),
    z.string().max(300, `${label}: enlace demasiado largo`).url(`${label}: enlace no válido`).refine((u) => !u || !/^https?:\/\/@/i.test(u), `${label}: pega el enlace completo, no solo el @usuario`).or(z.literal("")).optional(),
  );
/**
 * CIF / NIF: español (NIF, NIE o CIF con su control, también con el prefijo ES de IVA intracomunitario) o, si la
 * organización no es española, su identificador con el código del país delante (FR12345678901, DE123456789…).
 */
function fiscalIdProblem(v: string): string | null {
  if (!v) return null;
  if (/^[A-Z]{2}/.test(v) && !v.startsWith("ES")) return /^[A-Z]{2}[A-Z0-9]{3,38}$/.test(v) ? null : "CIF / NIF: el identificador extranjero va con el código del país delante y solo letras y números (p. ej. FR12345678901).";
  const no = spanishTaxIdError(v.startsWith("ES") ? v.slice(2) : v);
  return no ? `CIF / NIF: ${no.charAt(0).toLowerCase()}${no.slice(1)} Si no es español, pon delante el código del país (p. ej. FR12345678901).` : null;
}
const ORG_FIELDS = ["name", "spotify_url", "instagram_url", "tiktok_url", "website", "contact_email", "contact_phone", "fiscal_name", "fiscal_id", "fiscal_address"] as const;
const FISCAL_FIELDS = new Set(["fiscal_name", "fiscal_id", "fiscal_address", "name"]);

export async function updateMyOrg(input: { org_id: string; name: string; spotify_url?: string; instagram_url?: string; tiktok_url?: string; website?: string; contact_email?: string; contact_phone?: string; fiscal_name?: string; fiscal_id?: string; fiscal_address?: string }): Promise<Result> {
  const p = z
    .object({
      org_id: uuid,
      name: z.string().trim().min(2, "Nombre: mínimo 2 caracteres").max(120, "Nombre: máximo 120 caracteres"),
      spotify_url: orgUrl("Spotify"),
      instagram_url: orgUrl("Instagram", (h) => `https://www.instagram.com/${h}`),
      tiktok_url: orgUrl("TikTok", (h) => `https://www.tiktok.com/@${h}`),
      website: orgUrl("Web"),
      contact_email: z.string().trim().email("Email de contacto no válido").or(z.literal("")).optional(),
      contact_phone: z.string().trim().max(40, "Teléfono: demasiado largo").regex(/^(\+?[0-9 ()-]{6,})?$/, "Teléfono: solo números, espacios y + al principio").optional(),
      fiscal_name: z.string().trim().max(200, "Razón social: máximo 200 caracteres").optional(),
      fiscal_id: z.preprocess((v) => (typeof v === "string" ? v.replace(/[\s.-]/g, "").toUpperCase() : v), z.string().max(40, "CIF / NIF: demasiado largo").superRefine((v, ctx) => { const no = fiscalIdProblem(v); if (no) ctx.addIssue({ code: "custom", message: no }); }).optional()),
      fiscal_address: z.string().trim().max(300, "Dirección: máximo 300 caracteres").optional(),
    })
    .safeParse(input);
  if (!p.success) return fail(firstIssue(p.error));
  // Datos y equipo no mueven dinero ni campañas: se pueden cambiar con la organización en pausa.
  const g = await orgGuard({ orgId: p.data.org_id }, "org_data", { allowPaused: true });
  if (!g.ok) return denied(g);
  const admin = createAdminClient();
  const d = p.data;
  const next = { name: d.name, spotify_url: d.spotify_url || null, instagram_url: d.instagram_url || null, tiktok_url: d.tiktok_url || null, website: d.website || null, contact_email: d.contact_email || null, contact_phone: d.contact_phone || null, fiscal_name: d.fiscal_name || null, fiscal_id: d.fiscal_id || null, fiscal_address: d.fiscal_address || null };
  const { data: before } = await admin.from("organizations").select("*").eq("id", d.org_id).maybeSingle();
  if (!before) return fail("Organización no encontrada.");
  const changes = campaignDiff(before, next, ORG_FIELDS);
  if (!Object.keys(changes).length) return { ok: true, info: "No has cambiado nada." };
  const { error } = await admin.from("organizations").update({ ...next, updated_at: new Date().toISOString() }).eq("id", d.org_id);
  if (error) return fail(dbErrorMessage(error));
  // Registro de cambios y aviso a Ritmya si tocan datos de facturación.
  await logActivity(g.s.userId, "org.updated_by_member", "organization", d.org_id, { changes });
  if (Object.keys(changes).some((k) => FISCAL_FIELDS.has(k))) {
    await mailAdmins("datos de facturación", { name: g.s.profile.full_name ?? g.s.email, email: g.s.email }, `${next.name}: han cambiado ${Object.keys(changes).join(", ")}.\n${Object.entries(changes).map(([k, v]) => `${k}: ${v?.from ?? "—"} → ${v?.to ?? "—"}`).join("\n")}`, `/app/admin/artistas/${d.org_id}`);
  }
  revalidatePath("/app/artista", "layout");
  return { ok: true, info: "Guardado." };
}

/* ---------- Equipo (#148, #244) ---------- */
const INVITES_PER_DAY = 10;

/**
 * El responsable invita a una persona a su equipo (S3-3). Nunca crea una cuenta ya confirmada: si el email no tiene
 * cuenta, se crea como invitación de Auth (queda sin confirmar hasta que la persona abre el enlace de SU correo) y,
 * en cualquier caso, la membresía queda «invited» hasta que la persona pulsa «Aceptar» en su panel.
 */
export async function inviteTeammate(input: { org_id: string; name: string; email: string; role: "owner" | "member"; can_review_videos?: boolean }): Promise<Result> {
  const p = z.object({ org_id: uuid, name: z.string().trim().min(2, "Nombre: mínimo 2 caracteres").max(120, "Nombre: máximo 120 caracteres"), email: z.string().trim().toLowerCase().email("Email no válido"), role: z.enum(["owner", "member"]), can_review_videos: z.boolean().default(false) }).safeParse(input);
  if (!p.success) return fail(firstIssue(p.error));
  const g = await orgGuard({ orgId: p.data.org_id }, "team", { allowPaused: true });
  if (!g.ok) return denied(g);
  const admin = createAdminClient();
  const { org_id: orgId, email, name, role } = p.data;
  // Permiso de aprobar vídeos (S3-4): solo tiene sentido para un miembro; el responsable siempre puede.
  const canReviewVideos = role === "member" && p.data.can_review_videos;
  // Solo una organización aprobada invita (auditoría 01/12/2026): orgGuard solo para las rechazadas, y una sin revisar
  // podría crear cuentas e invitar a cualquiera antes de que Ritmya la apruebe.
  const { data: reviewed } = await admin.from("organizations").select("review_status").eq("id", orgId).maybeSingle();
  if (reviewed?.review_status !== "approved") return fail("Podrás invitar a tu equipo cuando Ritmya apruebe tu cuenta.");
  const { data: existing } = await admin.from("organization_members").select("id, user_id, status").eq("org_id", orgId).eq("email", email).maybeSingle();
  if (existing?.status === "active") return fail("Esa persona ya forma parte del equipo.");
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { count } = await admin.from("activity_log").select("id", { count: "exact", head: true }).eq("action", "org.invite_by_owner").eq("object_id", orgId).gte("created_at", since);
  if ((count ?? 0) >= INVITES_PER_DAY) return fail(`Has llegado al máximo de ${INVITES_PER_DAY} invitaciones al día. Inténtalo mañana o escríbenos.`);

  const { data: org } = await admin.from("organizations").select("name").eq("id", orgId).maybeSingle();
  const orgName = org?.name ?? "su organización";
  const inviter = g.s.profile.full_name || g.s.email;
  let userId: string;
  let created = false;
  let mailed = false;
  try {
    // Una cuenta existente nunca cambia de rol: un creador o un admin no se convierten en artista. Una nueva se crea
    // como invitación (sin confirmar): solo quien controla ese correo puede entrar con ella.
    const r = await createUserAsAdmin({
      email,
      fullName: name,
      role: "artist",
      invite: true,
      inviteMail: {
        subject: `Invitación al equipo de ${orgName} en Ritmya`,
        text: `Hola ${name.split(" ")[0]}, ${inviter} te ha invitado al panel de ${orgName} en Ritmya. Entra con el botón de abajo (enlace de un solo uso, caduca en 1 hora), acepta la invitación y crea tu contraseña desde Mi cuenta. Si no esperabas este correo, ignóralo.`,
        label: "Ver la invitación",
        next: "/app/artista",
      },
    });
    if (r.existed && r.role !== "artist") return fail("Ese email ya tiene una cuenta que no es de equipo (creador o Ritmya). Usa otro email.");
    userId = r.userId;
    created = !r.existed;
    mailed = !!r.mailed;
    const finalRole = await ensureProfile(userId, "artist", name, { created });
    if (finalRole !== "artist") return fail("Ese email ya tiene una cuenta que no es de equipo. Usa otro email.");
  } catch (e) {
    // El error de Supabase Auth viene en inglés y con detalles internos: se registra y se da un mensaje claro.
    reportError("inviteTeammate: crear la cuenta", e);
    return fail("No se ha podido crear la cuenta de esa persona. Revisa el email o inténtalo de nuevo en unos minutos.");
  }
  // La misma persona puede estar ya en el equipo con otra fila (p. ej. con el email anterior a un cambio): se busca
  // por cuenta, no solo por email, para no duplicarla (una fila por persona y organización).
  const { data: byUser } = await admin.from("organization_members").select("id, status").eq("org_id", orgId).eq("user_id", userId).maybeSingle();
  if (byUser?.status === "active") return fail("Esa persona ya forma parte del equipo.");
  // «invited» hasta que la persona acepte la invitación en su panel (acceptInvitation; ya no se activa sola, S3-3).
  const invite = { org_id: orgId, user_id: userId, email, full_name: name, role, can_review_videos: canReviewVideos, status: "invited" as const, invited_by: g.s.userId, invited_at: new Date().toISOString(), joined_at: null };
  let error;
  if (byUser) {
    // Reinvitación de alguien quitado o pendiente: se reutiliza su fila. Si además había otra fila con este email
    // (sin cuenta o de la misma persona), sobra.
    if (existing && existing.id !== byUser.id && (!existing.user_id || existing.user_id === userId)) await admin.from("organization_members").delete().eq("id", existing.id);
    ({ error } = await admin.from("organization_members").update(invite).eq("id", byUser.id));
  } else {
    ({ error } = await admin.from("organization_members").upsert(invite, { onConflict: "org_id,email" }));
  }
  if (error) return fail(dbErrorMessage(error));
  await logActivity(g.s.userId, "org.invite_by_owner", "organization", orgId, { email, role, can_review_videos: canReviewVideos, new_account: created });
  if (!created && !mailed) {
    // Ya tenía cuenta (y ya entró alguna vez): un aviso con el enlace a su panel (sin enlace de acceso: entra con su propia sesión).
    const r = await sendEmail(simpleMail(email, `Invitación al equipo de ${orgName} en Ritmya`, `Hola ${name.split(" ")[0]}, ${inviter} te ha invitado al panel de ${orgName} en Ritmya. Entra con tu cuenta y acepta la invitación. Si no esperabas este correo, ignóralo.`, { label: "Ver la invitación", href: `${siteUrl()}/app/artista` }));
    mailed = r.ok;
  }
  revalidatePath("/app/artista/organizacion");
  return { ok: true, info: mailed ? `Invitación enviada a ${email}. Tendrá acceso cuando la acepte.` : `Invitación guardada, pero no se pudo enviar el correo: dile que entre con «enlace por email» con ${email} y la acepte en su panel.` };
}

/** La persona invitada acepta (o rechaza) entrar en el equipo de una organización (S3-3). */
export async function answerInvitation(input: { member_id: string; accept: boolean }): Promise<Result> {
  const p = z.object({ member_id: uuid, accept: z.boolean() }).safeParse(input);
  if (!p.success) return fail("Datos no válidos.");
  const s = await requireRole("artist");
  const admin = createAdminClient();
  const patch = p.data.accept ? { status: "active" as const, joined_at: new Date().toISOString() } : { status: "removed" as const };
  const { data: rows, error } = await admin.from("organization_members").update(patch).eq("id", p.data.member_id).eq("user_id", s.userId).eq("status", "invited").select("org_id, invited_by, full_name, email");
  if (error) return fail(dbErrorMessage(error));
  if (!rows?.length) return fail("Esa invitación ya no está pendiente.");
  await logActivity(s.userId, p.data.accept ? "org.invite_accepted" : "org.invite_declined", "organization", rows[0].org_id, { member_id: p.data.member_id });
  // Aviso en el panel a quien invitó (solo a esa persona).
  const who = rows[0].full_name || rows[0].email;
  if (rows[0].invited_by) {
    const { error: nErr } = await admin.from("org_notifications").insert({ org_id: rows[0].org_id, user_id: rows[0].invited_by, kind: p.data.accept ? "invite_accepted" : "invite_declined", title: p.data.accept ? `${who} ha aceptado la invitación` : `${who} ha rechazado la invitación`, body: p.data.accept ? `${who} ya forma parte del equipo.` : `${who} no ha aceptado entrar en el equipo. Si fue un error, puedes volver a invitarle.`, href: "/app/artista/organizacion" });
    if (nErr) reportError("answerInvitation: aviso", nErr, { member: p.data.member_id });
  }
  if (p.data.accept) (await cookies()).set(ACTIVE_ORG_COOKIE, rows[0].org_id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/app/artista", maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/app/artista", "layout");
  return { ok: true, info: p.data.accept ? "Invitación aceptada." : "Invitación rechazada." };
}

export async function removeTeammate(input: { org_id: string; member_id: string }): Promise<Result> {
  const p = z.object({ org_id: uuid, member_id: uuid }).safeParse(input);
  if (!p.success) return fail("Datos no válidos.");
  const g = await orgGuard({ orgId: p.data.org_id }, "team", { allowPaused: true });
  if (!g.ok) return denied(g);
  if (p.data.member_id === g.member.id) return fail("No puedes quitarte a ti mismo: pide a otro responsable que lo haga.");
  const admin = createAdminClient();
  const { data: rows, error } = await admin.from("organization_members").update({ status: "removed" }).eq("id", p.data.member_id).eq("org_id", p.data.org_id).neq("status", "removed").select("email");
  if (error) return fail(dbErrorMessage(error));
  if (!rows?.length) return fail("No encontrado.");
  await logActivity(g.s.userId, "org.member_removed_by_owner", "organization", p.data.org_id, { member_id: p.data.member_id, email: rows[0].email });
  revalidatePath("/app/artista/organizacion");
  return { ok: true, info: `${rows[0].email} ya no tiene acceso.` };
}

export async function setTeammateRole(input: { org_id: string; member_id: string; role: "owner" | "member" }): Promise<Result> {
  const p = z.object({ org_id: uuid, member_id: uuid, role: z.enum(["owner", "member"]) }).safeParse(input);
  if (!p.success) return fail("Datos no válidos.");
  const g = await orgGuard({ orgId: p.data.org_id }, "team", { allowPaused: true });
  if (!g.ok) return denied(g);
  const admin = createAdminClient();
  // El trigger org_members_keep_owner impide dejar la organización sin responsable.
  const { data: rows, error } = await admin.from("organization_members").update({ role: p.data.role }).eq("id", p.data.member_id).eq("org_id", p.data.org_id).neq("status", "removed").select("email");
  if (error) return fail(dbErrorMessage(error));
  if (!rows?.length) return fail("No encontrado.");
  await logActivity(g.s.userId, "org.member_role", "organization", p.data.org_id, { member_id: p.data.member_id, role: p.data.role });
  revalidatePath("/app/artista", "layout");
  return { ok: true, info: "Rol actualizado." };
}

/**
 * El responsable activa o quita a un miembro el permiso de aprobar vídeos (S3-4): aprobar, pedir cambios o rechazar
 * borradores y decidir publicaciones, que mueve dinero de la bolsa al creador. El responsable siempre puede.
 */
export async function setTeammateVideoPermission(input: { org_id: string; member_id: string; can_review_videos: boolean }): Promise<Result> {
  const p = z.object({ org_id: uuid, member_id: uuid, can_review_videos: z.boolean() }).safeParse(input);
  if (!p.success) return fail("Datos no válidos.");
  const g = await orgGuard({ orgId: p.data.org_id }, "team", { allowPaused: true });
  if (!g.ok) return denied(g);
  const admin = createAdminClient();
  const { data: m, error: readError } = await admin.from("organization_members").select("email, full_name, role, can_review_videos").eq("id", p.data.member_id).eq("org_id", p.data.org_id).neq("status", "removed").maybeSingle();
  if (readError) return fail(dbErrorMessage(readError));
  if (!m) return fail("No encontrado.");
  if (m.role === "owner") return fail("El responsable siempre puede aprobar vídeos.");
  const who = m.full_name || m.email;
  if (m.can_review_videos === p.data.can_review_videos) return { ok: true, info: "No has cambiado nada." };
  const { error } = await admin.from("organization_members").update({ can_review_videos: p.data.can_review_videos }).eq("id", p.data.member_id).eq("org_id", p.data.org_id);
  if (error) return fail(dbErrorMessage(error));
  await logActivity(g.s.userId, "org.member_video_permission", "organization", p.data.org_id, { member_id: p.data.member_id, email: m.email, before: { can_review_videos: m.can_review_videos }, after: { can_review_videos: p.data.can_review_videos } });
  revalidatePath("/app/artista", "layout");
  return { ok: true, info: p.data.can_review_videos ? `${who} ya puede aprobar vídeos.` : `${who} ya no puede aprobar vídeos.` };
}

/** Un miembro (no responsable) pide acceso para alguien: avisa a los responsables, sin duplicados (#244). */
export async function requestTeammate(input: { org_id: string; name: string; email: string }): Promise<Result> {
  const p = z.object({ org_id: uuid, name: z.string().trim().min(2, "Nombre: mínimo 2 caracteres").max(120), email: z.string().trim().toLowerCase().email("Email no válido") }).safeParse(input);
  if (!p.success) return fail(firstIssue(p.error));
  const g = await orgGuard({ orgId: p.data.org_id }, "campaigns", { allowPaused: true });
  if (!g.ok) return denied(g);
  const admin = createAdminClient();
  const { data: existing } = await admin.from("organization_members").select("status").eq("org_id", p.data.org_id).eq("email", p.data.email).maybeSingle();
  if (existing && existing.status !== "removed") return fail(existing.status === "active" ? "Esa persona ya forma parte del equipo." : "Esa persona ya está invitada: solo falta que acepte la invitación.");
  const since = new Date(Date.now() - 7 * 24 * 3600_000).toISOString();
  const { data: prev } = await admin.from("activity_log").select("details").eq("action", "org.access_requested").eq("object_id", p.data.org_id).gte("created_at", since).limit(200);
  if ((prev ?? []).some((x) => (x.details as { email?: string } | null)?.email === p.data.email)) return fail("Ya pediste acceso para ese email esta semana. El responsable lo tiene pendiente.");
  if ((prev?.length ?? 0) >= 5 * 7) return fail("Demasiadas peticiones esta semana.");
  if (!(await logActivity(g.s.userId, "org.access_requested", "organization", p.data.org_id, { email: p.data.email, name: p.data.name }))) return fail("No se ha podido registrar la petición. Inténtalo de nuevo.");
  const owners = await orgOwners(p.data.org_id);
  const { data: org } = await admin.from("organizations").select("name").eq("id", p.data.org_id).maybeSingle();
  const text = `${g.s.profile.full_name ?? g.s.email} pide acceso al panel de ${org?.name ?? "la organización"} para ${p.data.name} (${p.data.email}). Como responsable, puedes invitarle desde Datos y equipo.`;
  // Solo lo ven los responsables (los que pueden invitar): un aviso para cada uno, no uno para todo el equipo.
  const ownerIds = [...new Set(owners.flatMap((o) => (o.user_id ? [o.user_id] : [])))];
  if (ownerIds.length) {
    const { error: nErr } = await admin.from("org_notifications").insert(ownerIds.map((user_id) => ({ org_id: p.data.org_id, user_id, kind: "access_request", title: `Petición de acceso para ${p.data.name}`, body: text, href: "/app/artista/organizacion" })));
    if (nErr) reportError("requestTeammate: aviso", nErr, { org: p.data.org_id });
  }
  if (owners.length) {
    await sendEmails(owners.map((o) => simpleMail(o.email, `Petición de acceso: ${p.data.name}`, text, { label: "Invitar", href: `${siteUrl()}/app/artista/organizacion` })), { org_id: p.data.org_id });
  } else {
    const from = { name: g.s.profile.full_name ?? g.s.email, email: g.s.email };
    const message = `${org?.name ?? "Organización"} (sin responsable): dar acceso a ${p.data.name} (${p.data.email}).`;
    // También en Mensajes (y en la bandeja), aunque falte el correo: el formato es el que lee parseTeamRequest.
    const { error: cErr } = await admin.from("contact_messages").insert({ name: from.name, email: from.email, kind: "invitar al equipo", message });
    if (cErr) reportError("requestTeammate: mensaje", cErr, { org: p.data.org_id });
    await mailAdmins("invitar al equipo", from, message, `/app/admin/artistas/${p.data.org_id}`);
  }
  return { ok: true, info: owners.length ? "Pedido. Hemos avisado al responsable de tu organización." : "Pedido. Ritmya le dará acceso." };
}

/* ---------- Propuestas de creadores (#44, #136, #137, #151, #240) ---------- */
const proposalSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("accept"), application_id: uuid, expected_cents: z.number().int().nullable().optional() }),
  z.object({ action: z.literal("counter"), application_id: uuid, expected_cents: z.number().int().nullable().optional(), counter_eur: eurAmountSchema({ min: 1, max: 100000, required: "Indica la contraoferta en euros", minText: "Mínimo 1 €", maxText: "Máximo 100.000 €" }), note: z.string().trim().max(500, "Nota: máximo 500 caracteres").optional() }),
  z.object({ action: z.literal("reject"), application_id: uuid, expected_cents: z.number().int().nullable().optional(), reason: z.string().trim().max(500, "Motivo: máximo 500 caracteres").optional() }),
]);
export type ProposalInput = z.input<typeof proposalSchema>;

export async function decideProposal(input: ProposalInput): Promise<Result> {
  const p = proposalSchema.safeParse(input);
  if (!p.success) return fail(firstIssue(p.error, "Datos no válidos."));
  const g = await orgGuard({ applicationId: p.data.application_id });
  if (!g.ok) return denied(g);
  const d = p.data;
  // La contraoferta y el precio esperado llegan en bruto (lo que ve el artista): la contraoferta se guarda en neto y
  // decideApplication compara el esperado con lo guardado pasado a bruto.
  let counterNet = 0;
  if (d.action === "counter") {
    const pct = await campaignPct(g.campaignId, g.orgId);
    if (pct == null) return fail(NO_PCT);
    // La contraoferta es un precio: el del creador ÷ (1 − % de servicio) (docs/precios-y-comisiones.md).
    // Con céntimos, el neto que se vuelve a ver como lo escrito (A14b).
    counterNet = fromOrgPriceExact(eurToCents(d.counter_eur), pct);
  }
  const r = await decideApplication(g.s.userId, "org", d.application_id, d.action === "counter" ? { action: "counter", counter_cents: counterNet, shown_cents: eurToCents(d.counter_eur), note: d.note } : d.action === "reject" ? { action: "reject", note: d.reason } : { action: "accept" }, d.expected_cents ?? null);
  if (!r.ok) return fail(r.error ?? "Error");
  refresh(g.campaignId);
  return r;
}

/* ---------- Vídeos (#43, #51, #142, #252) ---------- */
export async function reviewVideoOrg(input: { video_id: string; status: "approved" | "changes_requested" | "rejected"; comment?: string }): Promise<Result> {
  const p = z
    .object({ video_id: uuid, status: z.enum(["approved", "changes_requested", "rejected"]), comment: z.string().trim().max(1000, "Comentario: máximo 1.000 caracteres").optional() })
    .refine((d) => d.status === "approved" || (d.comment ?? "").length >= MIN_REVIEW_COMMENT, { message: `Explica al creador qué cambiar o por qué no (mínimo ${MIN_REVIEW_COMMENT} caracteres).`, path: ["comment"] })
    .safeParse(input);
  if (!p.success) return fail(firstIssue(p.error, "Datos no válidos."));
  // Decidir un vídeo mueve dinero de la bolsa: el responsable o un miembro con el permiso (S3-4).
  const g = await orgGuard({ videoId: p.data.video_id }, "videos");
  if (!g.ok) return denied(g);
  const r = await reviewVideo(g.s.userId, "org", p.data.video_id, p.data.status, p.data.comment);
  if (!r.ok) return fail(r.error ?? "Error");
  refresh(g.campaignId);
  return r;
}

export async function reverseVideoOrg(input: { video_id: string; reason: string }): Promise<Result> {
  const p = z.object({ video_id: uuid, reason: z.string().trim().min(5, "Escribe el motivo (mínimo 5 caracteres): lo verá el creador.").max(500, "Motivo: máximo 500 caracteres") }).safeParse(input);
  if (!p.success) return fail(firstIssue(p.error));
  const g = await orgGuard({ videoId: p.data.video_id }, "money");
  if (!g.ok) return denied(g);
  // «Gestionad las aprobaciones por mí»: anular una aprobación también es decisión de Ritmya.
  const ritmya = await orgVideoDecisionBlocked(p.data.video_id);
  if (ritmya) return fail(ritmya);
  const r = await reverseVideoApproval(g.s.userId, p.data.video_id, p.data.reason);
  if (!r.ok) return fail(r.error ?? "Error");
  refresh(g.campaignId);
  return r;
}

/* ---------- Baja de creadores y avisos (#40, #45) ---------- */
export async function removeCreatorOrg(input: { application_id: string; reason: string }): Promise<Result> {
  const p = z.object({ application_id: uuid, reason: z.string().trim().min(5, "Escribe el motivo (mínimo 5 caracteres): lo verá el creador.").max(500, "Motivo: máximo 500 caracteres") }).safeParse(input);
  if (!p.success) return fail(firstIssue(p.error));
  const g = await orgGuard({ applicationId: p.data.application_id });
  if (!g.ok) return denied(g);
  const r = await removeCreatorFromCampaign(g.s.userId, "org", p.data.application_id, p.data.reason);
  if (!r.ok) return fail(r.error ?? "Error");
  refresh(g.campaignId);
  return r;
}

export async function warnCreatorOrg(input: { application_id: string; category: keyof typeof WARNING_REASONS; reason: string }): Promise<Result & { count?: number }> {
  const p = z.object({ application_id: uuid, category: z.enum(["plazo", "brief", "calidad", "otro"]), reason: z.string().trim().min(5, "Explica el aviso (mínimo 5 caracteres): lo verá el creador.").max(500, "Motivo: máximo 500 caracteres") }).safeParse(input);
  if (!p.success) return fail(firstIssue(p.error));
  const g = await orgGuard({ applicationId: p.data.application_id });
  if (!g.ok) return denied(g);
  const { data: app } = await createAdminClient().from("campaign_applications").select("creator_id, campaign_id").eq("id", p.data.application_id).maybeSingle();
  if (!app) return fail("No encontrado.");
  const r = await issueStrike(g.s.userId, "org", { creator_id: app.creator_id, campaign_id: app.campaign_id, kind: "warning", reason: `${WARNING_REASONS_FOR_CREATOR[p.data.category]}: ${p.data.reason}` });
  if (!r.ok) return fail(r.error ?? "Error");
  refresh(app.campaign_id);
  return { ok: true, count: r.count, info: `Aviso enviado (lleva ${r.count} en los últimos 90 días).` };
}

/**
 * «Darle más tiempo» (especificación de RITMYA, Pendientes de publicar): a un creador fuera de plazo (aceptado, plazo
 * vencido, sin vídeo que cuente) se le da un plazo nuevo (extend_hours, 24 h), sin pasar del fin de la campaña. Se le
 * avisa. Una sola vez y solo dentro de la ventana del artista (extend_window_hours): pasada, el creador sale solo
 * (expire_deadlines_queued, auditoría de Joan 05/12/2026: N5 y A3).
 */
export async function extendDeadlineOrg(input: { application_id: string }): Promise<Result> {
  const p = z.object({ application_id: uuid }).safeParse(input);
  if (!p.success) return fail("Creador no válido.");
  const g = await orgGuard({ applicationId: p.data.application_id });
  if (!g.ok) return denied(g);
  const admin = createAdminClient();
  const { data: app } = await admin.from("campaign_applications").select("id, status, deadline_at, deadline_extended_at, creator_id, campaign_id").eq("id", p.data.application_id).maybeSingle();
  if (!app) return fail("No encontrado.");
  const [{ data: c }, { data: vids }, flow] = await Promise.all([
    admin.from("campaigns").select("name, status, end_date").eq("id", app.campaign_id).maybeSingle(),
    admin.from("campaign_videos").select("status").eq("application_id", app.id),
    getCampaignFlow(),
  ]);
  if (!c) return fail("No encontrado.");
  if (!isOverdue(app, vids ?? [], new Date(), c.status)) return fail("Este creador no está fuera de plazo.");
  if (app.deadline_extended_at) return fail("Ya le diste más tiempo una vez: si no entrega, saldrá de la campaña al vencer.");
  if (!overdueExit(app, flow.extend_window_hours).canExtend) return fail("Ha pasado el tiempo para darle más plazo: saldrá de la campaña en breve.");
  const hours = flow.extend_hours;
  const deadline = extendedDeadlineIso(new Date(), c.end_date ? madridDayEndIso(c.end_date) : null, hours);
  if (!deadline) return fail("La campaña termina antes: ya no se le puede dar más tiempo.");
  // Solo si sigue igual (aceptado, con el mismo plazo y sin tiempo extra): dos clics no suman 48 h.
  const { data: upd, error } = await admin.from("campaign_applications").update({ deadline_at: deadline, deadline_extended_at: new Date().toISOString() }).eq("id", app.id).eq("status", "accepted").eq("deadline_at", app.deadline_at!).is("deadline_extended_at", null).select("id");
  if (error) return fail(dbErrorMessage(error));
  if (!upd?.length) return fail("Ya se había cambiado el plazo. Recarga la página.");
  await log(g.s.userId, "org.deadline_extended", app.campaign_id, { application_id: app.id, deadline_at: deadline });
  const notice = { title: `Tienes ${hours} h más para publicar`, body: `El artista te da más tiempo en «${c.name}». Sube tu vídeo antes de que se acabe: si no, saldrás de la campaña.`, href: "/app/creador/mis-campanas?apartado=pendientes" };
  after(async () => {
    await addCreatorNotice(app.creator_id, { ...notice, kind: "deadline" });
    await pushCreatorNotice(app.creator_id, notice);
  });
  refresh(app.campaign_id);
  return { ok: true, info: `Le has dado ${hours} h más (solo se puede una vez). Se le ha avisado.` };
}

/**
 * «Pedir boost code» (especificación de RITMYA): sobre un vídeo aprobado, el artista pide al creador el código de
 * Spark Ads. Al creador le llega un aviso y una push, y una tarjeta en Mis campañas → Solicitudes para pegarlo.
 */
export async function requestBoostCodeOrg(input: { video_id: string }): Promise<Result> {
  const p = z.object({ video_id: uuid }).safeParse(input);
  if (!p.success) return fail("Vídeo no válido.");
  const g = await orgGuard({ videoId: p.data.video_id }, "videos");
  if (!g.ok) return denied(g);
  const admin = createAdminClient();
  const { data: v } = await admin.from("campaign_videos").select("id, status, creator_id, campaign_id, boost_requested_at").eq("id", p.data.video_id).maybeSingle();
  if (!v) return fail("No encontrado.");
  const problem = boostRequestProblem(v);
  if (problem) return fail(problem);
  // Solo si aún no estaba pedido: dos clics no mandan dos avisos.
  const { data: upd, error } = await admin.from("campaign_videos").update({ boost_requested_at: new Date().toISOString(), boost_requested_by: g.s.userId }).eq("id", v.id).is("boost_requested_at", null).select("id");
  if (error) return fail(dbErrorMessage(error));
  if (!upd?.length) return fail("Ya lo habías pedido.");
  await log(g.s.userId, "org.boost_requested", v.campaign_id, { video_id: v.id });
  const { data: c } = await admin.from("campaigns").select("name, artist_name").eq("id", v.campaign_id).maybeSingle();
  const who = c?.artist_name || "El artista";
  const notice = { title: `${who} te pide el boost code`, body: `${who} te pide el boost code de tu vídeo de «${c?.name ?? "la campaña"}». ${BOOST_HELP}`, href: "/app/creador/mis-campanas?apartado=solicitudes" };
  after(async () => {
    await addCreatorNotice(v.creator_id, { ...notice, kind: "boost" });
    await pushCreatorNotice(v.creator_id, notice);
  });
  refresh(v.campaign_id);
  return { ok: true, info: "Boost code pedido. Te avisamos cuando lo envíe." };
}
