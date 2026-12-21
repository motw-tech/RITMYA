"use server";
import { revalidatePath } from "next/cache";
import { billingPublishProblem, publishRulesProblem } from "@/lib/campaign-publish-rules";
import { campaignServicePct } from "@/lib/campaign-service";
import { after } from "next/server";
import { announceCampaign } from "@/lib/push/broadcast";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { notifyOrg } from "@/lib/campaign-flow";
import { briefProblem, CHANGE_REQUEST_FIELDS, FIELD_LABEL, MIN_BRIEF, type ChangeField } from "@/lib/campaign-form";
import { dbErrorMessage, reportError } from "@/lib/db";
import { madridDayEndIso } from "@/lib/dates";
import { audit } from "@/lib/audit";
import type { TablesUpdate } from "@/lib/database.types";
import { permissionError } from "@/lib/admin-permissions";
import { changeRequestError } from "@/lib/campaign-rules";
import { CAMPAIGN_CPM_LIMITS, formatMoney } from "@/lib/pricing";
import { campaignFormats, cpmsForFormats, FORMATS, parseCpmByFormat } from "@/lib/campaign-formats";
import { getPricingParams } from "@/lib/config";
import { toOrgGross } from "@/lib/economics";

/**
 * Bandeja del admin para lo que proponen las organizaciones (#144, #48): campañas nuevas o editadas en revisión,
 * propuestas de cambios sobre campañas publicadas y ampliaciones de bolsa pendientes de ingreso.
 */
type R = { ok: boolean; error?: string; info?: string };
const uuid = z.string().uuid();
const note = z.string().trim().max(1000).optional();

function refresh(campaignId: string) {
  revalidatePath("/app/admin");
  revalidatePath(`/app/admin/campanas/${campaignId}`);
  revalidatePath("/app/admin/campanas");
  revalidatePath("/app/artista", "layout");
  revalidatePath("/app/creador/campanas");
}

/**
 * Publica una campaña propuesta por la organización (ya la aprobó al proponerla): pasa a «Aprobada». Las campañas por
 * formato (13/11/2026) se publican con el CPM de cada formato que fija Ritmya (por defecto, los de Parámetros).
 */
export async function approveCampaignReview(input: { id: string; cpm_by_format?: Record<string, number> }): Promise<R> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { ok: false, error: denied };
  const cpmValue = z.number({ error: "CPM: escribe un número" }).min(CAMPAIGN_CPM_LIMITS.min, "El CPM de cada formato: mínimo 0,10 €").max(CAMPAIGN_CPM_LIMITS.max, `El CPM de cada formato: máximo ${CAMPAIGN_CPM_LIMITS.max} €`);
  const p = z.object({ id: uuid, cpm_by_format: z.partialRecord(z.enum(FORMATS), cpmValue).optional() }).safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Datos no válidos" };
  const admin = createAdminClient();
  // Sin brief no se publica (#F12): se devuelve a la organización para que lo escriba.
  const { data: cur, error: readError } = await admin.from("campaigns").select("id, org_id, kind, sound_url, artist_name, song_title, budget_cents, brief, trend_by_ritmya, formats, content_type, cpm_eur, cpm_by_format").eq("id", p.data.id).maybeSingle();
  if (readError) return { ok: false, error: dbErrorMessage(readError) };
  const noBrief = briefProblem(cur?.brief);
  // «Creadme el trend»: el brief lo escribe Ritmya antes de publicarla (la organización la envió sin él).
  if (cur?.trend_by_ritmya && noBrief) return { ok: false, error: `Ritmya tiene que crear el trend: escribe el brief en «Datos de la campaña» (mínimo ${MIN_BRIEF} caracteres) antes de publicarla.` };
  if (cur && noBrief) return { ok: false, error: `${noBrief} Devuélvesela a la organización para que lo complete.` };
  // A4 de la auditoría de Joan: sin sound de TikTok, artista, canción o el presupuesto mínimo no se publica.
  const badRules = cur ? await publishRulesProblem(cur) : null;
  if (badRules) return { ok: false, error: `${badRules} Corrígelo en «Datos de la campaña» o devuélvesela a la organización.` };
  // Pregunta 4 de Codex: datos fiscales, o dentro de los 7 días desde el alta.
  const badBilling = cur ? await billingPublishProblem(cur.org_id, "admin") : null;
  if (badBilling) return { ok: false, error: badBilling };
  // CPM por formato (13/11/2026): todas las campañas nuevas van por él. Lo que no se escriba, el de Parámetros.
  const formats = cur ? campaignFormats(cur) : [];
  let cpmPatch: { cpm_by_format: Record<string, number> } | null = null;
  if (cur && cur.cpm_eur == null && formats.length) {
    // SEC-5: el CPM fija lo que cobra cada creador. Sin «Ajustar dinero» se publica con los de Parámetros, como al crearla.
    const fromClient = permissionError(s.profile, "money.adjust") ? {} : (p.data.cpm_by_format ?? {});
    const given = { ...(parseCpmByFormat(cur.cpm_by_format) ?? {}), ...fromClient };
    cpmPatch = { cpm_by_format: cpmsForFormats(formats, given, await getPricingParams()) };
  }
  // Las fechas las pone la base de datos al publicarla: empieza hoy (o el inicio elegido) y dura un mes (campaigns_one_month).
  // Al publicarla se cobra la cuota de los servicios contratados (trigger campaigns_charge_service_fee): si ni con el
  // crédito permitido hay saldo, la base de datos rechaza la publicación con el motivo.
  const { data: rows, error } = await admin.from("campaigns").update({ status: "approved", review_note: null, ...cpmPatch }).eq("id", p.data.id).eq("status", "pending_review").select("id, name, org_id, cpm_eur, submitted_by, budget_cents, service_fee_cents");
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const c = rows?.[0];
  if (!c) return { ok: false, error: "La campaña ya no está en revisión." };
  const feeCents = c.service_fee_cents > 0 ? c.service_fee_cents : 0;
  // La organización la aprobó al enviarla: queda registrada como decisión suya. El aviso del panel («… está aprobada»)
  // lo crea el trigger campaigns_on_status; aquí solo el correo.
  if (c.submitted_by) {
    const { error: decidedError } = await admin.from("campaigns").update({ org_decided_by: c.submitted_by, org_decided_at: new Date().toISOString() }).eq("id", c.id);
    if (decidedError) reportError("approveCampaignReview: decisión de la organización", decidedError, { campaign: c.id });
  }
  // Notificación a todos los creadores aprobados (21/11/2026).
  after(() => announceCampaign(c.id));
  await audit(s.userId, "campaign.review_approved", "campaign", c.id, feeCents || cpmPatch ? { ...(feeCents ? { service_fee_cents: feeCents } : {}), ...(cpmPatch ?? {}) } : undefined);
  // Como al aprobarla la organización (decideCampaign): si la bolsa supera el saldo libre + el crédito, se avisa.
  // Si no se puede leer el saldo, no se avisa (en lugar de comparar con 0 €).
  let short = false;
  let credit = 0;
  // La organización ve los importes en bruto, con el % de la campaña dentro (reunión del 06/11/2026; 05/12/2026).
  let servicePct = 0;
  if (c.budget_cents != null) {
    const [{ data: free, error: freeError }, { data: org }] = await Promise.all([admin.rpc("org_free_balance", { p_org: c.org_id }), admin.from("organizations").select("credit_limit_cents, service_pct").eq("id", c.org_id).maybeSingle()]);
    credit = org?.credit_limit_cents ?? 0;
    servicePct = await campaignServicePct(c.id, Number(org?.service_pct ?? 0));
    short = !freeError && free != null && Number(free) + credit < 0;
  }
  const shortText = short && c.budget_cents != null ? `El presupuesto de esta campaña (${formatMoney(toOrgGross(c.budget_cents, servicePct))}) supera vuestro saldo libre${credit ? " y el crédito permitido" : ""}: la diferencia queda pendiente de ingresar (vuestro saldo quedará en negativo).` : "";
  await notifyOrg(c.org_id, `Campaña publicada: ${c.name}`, `Ritmya ha revisado y publicado «${c.name}». Los creadores ya pueden verla y proponer su precio.${feeCents ? ` Hemos cargado ${formatMoney(feeCents)} de los servicios contratados a vuestro saldo.` : ""}${shortText ? ` ${shortText}` : ""}`, `/app/artista/campanas/${c.id}`, { kind: "campaign_published", panel: false });
  refresh(c.id);
  return { ok: true, info: `Publicada. Avisamos a la organización.${feeCents ? ` Servicios cobrados: ${formatMoney(feeCents)}.` : ""}${short ? ` El presupuesto (${formatMoney(c.budget_cents ?? 0)}) supera su saldo libre${credit ? " y el crédito permitido" : ""}: la diferencia queda pendiente de ingresar.` : ""}` };
}

/** Devuelve la campaña a la organización con lo que tiene que cambiar (sigue en revisión). */
export async function returnCampaignReview(input: { id: string; note: string }): Promise<R> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { ok: false, error: denied };
  const p = z.object({ id: uuid, note: z.string().trim().min(5, "Explica qué tienen que cambiar").max(1000) }).safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Datos no válidos" };
  const admin = createAdminClient();
  const { data: rows, error } = await admin.from("campaigns").update({ review_note: p.data.note }).eq("id", p.data.id).eq("status", "pending_review").select("id, name, org_id");
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const c = rows?.[0];
  if (!c) return { ok: false, error: "La campaña ya no está en revisión." };
  await audit(s.userId, "campaign.review_returned", "campaign", c.id, { note: p.data.note });
  await notifyOrg(c.org_id, `Cambios pedidos en ${c.name}`, `Antes de publicar «${c.name}», Ritmya te pide: ${p.data.note}`, `/app/artista/campanas/${c.id}/editar`, { kind: "campaign_returned" });
  refresh(c.id);
  return { ok: true, info: "Devuelta a la organización con tus comentarios." };
}

/** Aplica (o rechaza) una propuesta de cambios sobre una campaña publicada. */
export async function decideChangeRequest(input: { id: string; approve: boolean; note?: string }): Promise<R> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { ok: false, error: denied };
  const p = z.object({ id: uuid, approve: z.boolean(), note }).safeParse(input);
  if (!p.success) return { ok: false, error: "Datos no válidos" };
  const admin = createAdminClient();
  const { data: r, error: readError } = await admin.from("campaign_change_requests").select("*").eq("id", p.data.id).maybeSingle();
  if (readError) return { ok: false, error: dbErrorMessage(readError) };
  if (!r || r.status !== "pending") return { ok: false, error: "Esta propuesta ya no está pendiente." };
  const { data: c, error: campError } = await admin.from("campaigns").select("*").eq("id", r.campaign_id).maybeSingle();
  if (campError) return { ok: false, error: dbErrorMessage(campError) };
  if (!c) return { ok: false, error: "Campaña no encontrada." };
  const now = new Date().toISOString();
  const changes = r.changes as Record<string, { from: unknown; to: unknown }>;
  const patch: Record<string, unknown> = {};
  if (p.data.approve) {
    if (c.status === "finished" || c.status === "cancelled") return { ok: false, error: "La campaña está cerrada." };
    for (const k of CHANGE_REQUEST_FIELDS) if (k in changes) patch[k] = changes[k].to ?? null;
    // Propuestas anteriores al 13/11/2026 con el tipo único: la base de datos pasa el tipo a formatos.
    if ("content_type" in changes && !("formats" in changes)) patch.content_type = changes.content_type.to ?? "other";
    if ("formats" in patch && !Array.isArray(patch.formats)) patch.formats = [];
    // El CPM fija lo que cobra cada creador: aplicarlo es una decisión de dinero (como la bolsa).
    if ("cpm_eur" in patch) {
      const deniedMoney = permissionError(s.profile, "money.adjust");
      if (deniedMoney) return { ok: false, error: `${deniedMoney} (la propuesta cambia el CPM).` };
    }
    // Las mismas reglas que al editar la campaña, sobre el resultado combinado (#341).
    const { count: accepted, error: countError } = await admin.from("campaign_applications").select("id", { count: "exact", head: true }).eq("campaign_id", c.id).eq("status", "accepted");
    if (countError) return { ok: false, error: dbErrorMessage(countError) };
    const invalidChange = changeRequestError({ ...c, ...patch } as typeof c, accepted ?? 0, "end_date" in patch && patch.end_date !== c.end_date);
    if (invalidChange) return { ok: false, error: `No se puede aplicar: ${invalidChange} Recházala con una nota para la organización.` };
  }
  // Primero se reclama la petición: dos admins a la vez no la aplican dos veces (#341).
  const { data: rows, error } = await admin.from("campaign_change_requests").update({ status: p.data.approve ? "approved" : "rejected", decided_by: s.userId, decided_at: now, admin_note: p.data.note || null }).eq("id", r.id).eq("status", "pending").select("id");
  if (error) return { ok: false, error: dbErrorMessage(error) };
  if (!rows?.length) return { ok: false, error: "Esta propuesta acaba de cambiar." };
  if (p.data.approve) {
    const { error: upError } = await admin.from("campaigns").update(patch as TablesUpdate<"campaigns">).eq("id", c.id);
    if (upError) {
      // No se ha aplicado: la petición vuelve a quedar pendiente.
      const { error: backError } = await admin.from("campaign_change_requests").update({ status: "pending", decided_by: null, decided_at: null, admin_note: null }).eq("id", r.id).eq("decided_by", s.userId);
      if (backError) {
        // Queda «aprobada» sin aplicarse y fuera de la bandeja: que se sepa para corregirla a mano.
        reportError("decideChangeRequest: devolver a pendiente", backError, { request: r.id, campaign: c.id });
        return { ok: false, error: `No se ha aplicado (${dbErrorMessage(upError)}) y la petición no ha podido volver a pendiente: queda marcada como aprobada sin aplicar. Avisa para corregirla.` };
      }
      return { ok: false, error: dbErrorMessage(upError) };
    }
    // Fin adelantado: los plazos abiertos de los creadores no pasan del nuevo fin (como al aceptarlos, accept_application).
    const newEnd = typeof patch.end_date === "string" ? patch.end_date : null;
    if (newEnd && (!c.end_date || newEnd < c.end_date)) {
      const endIso = madridDayEndIso(newEnd);
      const { error: dlError } = await admin.from("campaign_applications").update({ deadline_at: endIso }).eq("campaign_id", c.id).eq("status", "accepted").gt("deadline_at", endIso);
      if (dlError) reportError("decideChangeRequest: recortar plazos", dlError, { campaign: c.id });
    }
  }
  const fields = Object.keys(changes).map((k) => FIELD_LABEL[k as ChangeField] ?? k).join(", ");
  // Antes → después con la campaña leída (no con el «from» que vio la organización, que puede estar desfasado).
  const before: Record<string, unknown> = {};
  for (const k of Object.keys(patch)) before[k] = (c as Record<string, unknown>)[k];
  await audit(s.userId, p.data.approve ? "campaign.changes_approved" : "campaign.changes_rejected", "campaign", c.id, { request: r.id, ...(p.data.approve ? { before, after: patch } : { requested: changes }), note: p.data.note || null });
  await notifyOrg(c.org_id, p.data.approve ? `Cambios aplicados en ${c.name}` : `Cambios no aplicados en ${c.name}`, p.data.approve ? `Ritmya ha aplicado tus cambios (${fields}) en «${c.name}».` : `Ritmya no ha aplicado tus cambios (${fields}) en «${c.name}»${p.data.note ? `: ${p.data.note}` : "."}`, `/app/artista/campanas/${c.id}`, { kind: "campaign_changes" });
  refresh(c.id);
  return { ok: true, info: p.data.approve ? "Cambios aplicados." : "Propuesta rechazada." };
}

/**
 * Aplica una ampliación de bolsa pendiente aunque falte saldo (p. ej. con crédito acordado) o la anula. Forzarla es
 * una decisión de dinero: exige «Mover dinero» y, si ni con el crédito permitido hay saldo para pagarla, avisa de
 * que los vídeos no se podrán aprobar y pide confirmación (#316).
 */
export async function decideBudgetRequest(input: { id: string; apply: boolean; confirmed?: boolean; note?: string }): Promise<R & { confirm?: string }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { ok: false, error: denied };
  const p = z.object({ id: uuid, apply: z.boolean(), confirmed: z.boolean().optional(), note }).safeParse(input);
  if (!p.success) return { ok: false, error: "Datos no válidos" };
  if (p.data.apply) {
    const deniedMoney = permissionError(s.profile, "money.adjust");
    if (deniedMoney) return { ok: false, error: deniedMoney };
  }
  const admin = createAdminClient();
  const { data: r, error: readError } = await admin.from("campaign_budget_requests").select("id, org_id, campaign_id, status, amount_cents").eq("id", p.data.id).maybeSingle();
  if (readError) return { ok: false, error: dbErrorMessage(readError) };
  if (!r || r.status !== "pending") return { ok: false, error: "Esta ampliación ya no está pendiente." };
  if (p.data.apply && !p.data.confirmed) {
    const [{ data: free, error: e1 }, { data: org, error: e2 }] = await Promise.all([admin.rpc("org_free_balance", { p_org: r.org_id }), admin.from("organizations").select("credit_limit_cents").eq("id", r.org_id).maybeSingle()]);
    if (e1 || e2) return { ok: false, error: dbErrorMessage(e1 ?? e2) };
    const room = Number(free ?? 0) + (org?.credit_limit_cents ?? 0);
    if (room < r.amount_cents) {
      return { ok: false, confirm: `Ni con el crédito permitido (${formatMoney(org?.credit_limit_cents ?? 0)}) hay saldo para ${formatMoney(r.amount_cents)}: queda ${formatMoney(room)}. El presupuesto se amplía y la diferencia queda pendiente de ingresar (su saldo quedará en negativo).` };
    }
  }
  const { data, error } = p.data.apply
    ? await admin.rpc("apply_budget_requests", { p_org: r.org_id, p_actor: s.userId, p_request: r.id, p_force: true })
    : await admin.rpc("cancel_budget_request", { p_request: r.id, p_actor: s.userId }).then((x) => ({ data: x.error ? null : 0, error: x.error }));
  if (error) return { ok: false, error: dbErrorMessage(error) };
  // Anulada: la organización se entera con el motivo (al aplicarla ya la avisa apply_budget_requests).
  if (!p.data.apply) {
    const { data: c } = await admin.from("campaigns").select("name").eq("id", r.campaign_id).maybeSingle();
    const name = c?.name ?? "tu campaña";
    await notifyOrg(r.org_id, `Ampliación de presupuesto anulada · ${name}`, `Ritmya ha anulado la ampliación de ${formatMoney(toOrgGross(r.amount_cents, await campaignServicePct(r.campaign_id, (await admin.from("organizations").select("service_pct").eq("id", r.org_id).maybeSingle()).data?.service_pct ?? 0)))} pendiente en «${name}»${p.data.note ? `: ${p.data.note}` : "."} Si la sigues necesitando, vuelve a pedirla desde la campaña.`, `/app/artista/campanas/${r.campaign_id}`, { kind: "budget" });
  }
  refresh(r.campaign_id);
  return { ok: true, info: p.data.apply ? (data ? "Ampliación aplicada." : "No se pudo aplicar (la campaña ya no la admite).") : "Ampliación anulada. Avisamos a la organización." };
}
