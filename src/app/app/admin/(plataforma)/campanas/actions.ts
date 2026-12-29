"use server";
import { fromOrgPrice, fromOrgPriceExact, orgInputToNet, orgPriceInputToNet } from "@/lib/economics";
import { campaignServicePct } from "@/lib/campaign-service";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { announceCampaign } from "@/lib/push/broadcast";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { campaignStatusMail, mailsInfo, sendEmails } from "@/lib/email";
import { closeCampaign, decideApplication, finishCampaign, issueStrike, orgBalance, removeCreatorFromCampaign, reviewVideo } from "@/lib/campaign-flow";
import { formatMoney } from "@/lib/pricing";
import { siteUrl } from "@/lib/env";
import { checked, dbErrorMessage, reportError } from "@/lib/db";
import { audit } from "@/lib/audit";
import { deliverableEmail, notifyOrg } from "@/lib/notify";
import { execStrikePenalty } from "@/lib/money-ops";
import { canTransition } from "@/lib/campaign-transitions";
import { CAMPAIGN_STATUS } from "@/lib/org-types";
import { invalid, optionalHttpUrl, optionalInt, optionalNumber, requiredNumber, uuid, z } from "@/lib/validation";
import type { ActionState } from "@/lib/action-state";
import type { CampaignStatus, Json, VideoStatus } from "@/lib/database.types";
import { hasPermission, permissionError } from "@/lib/admin-permissions";
import { briefProblem, campaignRulesProblems, cpmField, durationProblem, firstProblem, formatBriefsField, formatBriefsRow, formatsField, formatsProblem, hashtagsField, isTikTokPostUrl, platformsField, SOUND_IS_POST, targetCitiesField, targetGenderField, type FormatBriefs } from "@/lib/campaign-form";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { isShortTikTok, resolveFormatSounds, resolveSoundUrl } from "@/lib/scraping/short-links";
import { billingPublishProblem, publishRulesProblem, SOUND_NOT_RESOLVED } from "@/lib/campaign-publish-rules";
import { servicesFromForm, servicesRow } from "@/lib/campaign-services";
import { contentTypeForFormats, cpmsForFormats, FORMATS, parseCpmByFormat, type Format } from "@/lib/campaign-formats";
import { getPricingParams } from "@/lib/config";
import type { PricingParams } from "@/lib/pricing";
import { changeRequestError } from "@/lib/campaign-rules";
import { todayMadrid } from "@/lib/creator/rules";
import { madridDayEndIso } from "@/lib/dates";
import { ageCheck } from "@/lib/creator/demographics";

const LABELS = { org_id: "Organización", name: "Nombre", platforms: "Redes", hashtags: "Hashtags y menciones", sound_url: "Sound", cover_url: "Portada", cover_video_url: "Vídeo de portada", material_url: "Material", budget_eur: "Presupuesto", cpm_eur: "CPM", formats: "Formatos", cpm_photo_trend: "CPM de fotos", cpm_lipsync: "CPM de lip sync", cpm_dance_trend: "CPM de baile", suggested_min_eur: "Orientación mínima", suggested_max_eur: "Orientación máxima", end_date: "Fin", max_creators: "Máx. creadores", max_videos_per_creator: "Máx. vídeos por creador", counter_eur: "Contraoferta", reason: "Motivo", amount_eur: "Importe" };

const money = optionalNumber(z.number().min(0).max(1_000_000));
// Bolsa y máximos de la campaña (mismo criterio que src/lib/campaign-form.ts): vacío = sin bolsa / sin límite; con 0
// la campaña no admitiría a nadie (accept_application, approve_video).
const budgetMoney = optionalNumber(z.number().min(1, "mínimo 1 € (déjalo vacío si no quieres presupuesto).").max(1_000_000));
const limitInt = optionalNumber(z.number().int("Escribe un número entero.").min(1, "mínimo 1 (déjalo vacío si no quieres límite).").max(10_000));
const date = z.preprocess((v) => (v === "" || v == null ? undefined : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida.").optional());

/**
 * Datos de la campaña. El estado NO se edita aquí (#165): al crear solo se elige entre borrador y «esperando
 * aprobación»; después, solo con los botones de estado. Las comisiones por vídeo del modelo antiguo
 * (platform_pct / creator_pct) ya no se aceptan (#269).
 */
const fieldsSchema = z.object({
  org_id: uuid(),
  name: z.string().trim().min(2, "La campaña necesita un nombre.").max(120),
  artist_name: z.string().trim().max(120).optional(),
  song_title: z.string().trim().max(160).optional(),
  sound_url: optionalHttpUrl(),
  cover_url: optionalHttpUrl(),
  cover_video_url: optionalHttpUrl(),
  material_url: optionalHttpUrl(),
  // Redes de la campaña (#290) y hashtags obligatorios de la publicación (#291): los mismos campos que el
  // formulario de la organización (src/lib/campaign-form.ts).
  platforms: platformsField,
  hashtags: hashtagsField,
  // Formatos (13/11/2026) y quién decide propuestas, vídeos y trend (reunión del 06/11/2026). Desde el admin no hay cuota.
  formats: formatsField,
  svc_select: z.unknown().optional(),
  svc_trend: z.unknown().optional(),
  svc_review: z.unknown().optional(),
  brief: z.string().trim().max(5000).optional(),
  format_briefs: formatBriefsField,
  target_gender: targetGenderField,
  target_cities: targetCitiesField,
  rules: z.string().trim().max(3000).optional(),
  delivery_days: requiredNumber(z.number().int().min(1).max(90)).default(3),
  max_videos_per_creator: limitInt,
  budget_eur: budgetMoney,
  cpm_eur: cpmField(),
  // CPM por formato (13/11/2026): «format» en las campañas nuevas; «legacy», las anteriores con su CPM único o sin CPM.
  cpm_mode: z.enum(["format", "legacy"]).default("legacy"),
  cpm_photo_trend: cpmField("CPM de fotos"),
  cpm_lipsync: cpmField("CPM de lip sync"),
  cpm_dance_trend: cpmField("CPM de baile"),
  suggested_min_eur: money,
  suggested_max_eur: money,
  max_creators: limitInt,
  start_date: date,
  end_date: date,
});
const withChecks = <T extends z.ZodType<z.infer<typeof fieldsSchema>>>(s: T) =>
  s
    .refine((d) => !d.start_date || !d.end_date || d.start_date <= d.end_date, { message: "La fecha de fin no puede ser anterior a la de inicio.", path: ["end_date"] })
    .refine((d) => d.suggested_min_eur == null || d.suggested_max_eur == null || d.suggested_min_eur <= d.suggested_max_eur, { message: "La orientación mínima no puede ser mayor que la máxima.", path: ["suggested_max_eur"] });
const createSchema = withChecks(fieldsSchema.extend({ status: z.enum(["draft", "pending_approval"]).default("pending_approval") }));
const updateSchema = withChecks(fieldsSchema);

/** CPM por formato del formulario: el escrito para cada formato elegido (o el de Parámetros); null sin formatos. */
function formatCpmsOf(d: z.infer<typeof fieldsSchema>, params: PricingParams): Record<string, number> | null {
  if (!d.formats.length) return null;
  const given: Partial<Record<Format, number | undefined>> = { photo_trend: d.cpm_photo_trend, lipsync: d.cpm_lipsync, dance_trend: d.cpm_dance_trend };
  return cpmsForFormats(d.formats, given, params);
}

/** Mismo CPM por formato (orden de las claves aparte). */
function sameFormatCpms(a: unknown, b: unknown): boolean {
  const x = parseCpmByFormat(a);
  const y = parseCpmByFormat(b);
  if (!x || !y) return x === y;
  const keys = new Set([...Object.keys(x), ...Object.keys(y)]) as Set<Format>;
  return [...keys].every((k) => x[k] === y[k]);
}

const clean = (d: z.infer<typeof fieldsSchema>, params: PricingParams) => ({
  org_id: d.org_id,
  name: d.name,
  artist_name: d.artist_name || null,
  song_title: d.song_title || null,
  sound_url: d.sound_url || null,
  cover_url: d.cover_url || null,
  cover_video_url: d.cover_video_url || null,
  material_url: d.material_url || null,
  platforms: d.platforms,
  hashtags: d.hashtags,
  formats: d.formats,
  content_type: contentTypeForFormats(d.formats),
  ...servicesRow(servicesFromForm(d)),
  brief: d.brief || null,
  format_briefs: formatBriefsRow(d.format_briefs as FormatBriefs, d.formats) as Json,
  target_gender: d.target_gender,
  target_cities: d.target_cities,
  rules: d.rules || null,
  delivery_days: d.delivery_days,
  // Un vídeo por creador y campaña (reunión del 13/11/2026): también al editar, venga lo que venga del formulario.
  max_videos_per_creator: 1,
  budget_cents: d.budget_eur != null ? Math.round(d.budget_eur * 100) : null,
  // Campañas nuevas: CPM por formato y sin CPM único. Las anteriores conservan su CPM único (o ninguno).
  cpm_eur: d.cpm_mode === "format" ? null : (d.cpm_eur ?? null),
  ...(d.cpm_mode === "format" ? { cpm_by_format: formatCpmsOf(d, params) } : {}),
  suggested_min_cents: d.suggested_min_eur != null ? Math.round(d.suggested_min_eur * 100) : null,
  suggested_max_cents: d.suggested_max_eur != null ? Math.round(d.suggested_max_eur * 100) : null,
  max_creators: d.max_creators ?? null,
  start_date: d.start_date ?? null,
  end_date: d.end_date ?? null,
});

/**
 * El admin escribe el dinero como lo ve el artista y se guarda en neto, con el % de servicio de su organización:
 *  · presupuesto total → bolsa (1.000 € al 20 % = 800 €);
 *  · orientación mín./máx. por vídeo → precio del creador (máx. 100 € al 20 % = 83,33 €: el creador propone como mucho
 *    83 € y el artista lo ve a 99,60 €, nunca por encima de su máximo).
 * Si un valor coincide con el guardado (en lo que ve el artista), se conserva. docs/precios-y-comisiones.md
 */
async function moneyToNet<T extends { org_id: string; budget_cents: number | null; suggested_min_cents: number | null; suggested_max_cents: number | null }>(
  row: T,
  current: { id: string; org_id: string; status: string; budget_cents: number | null; suggested_min_cents: number | null; suggested_max_cents: number | null } | null,
): Promise<T> {
  if (row.budget_cents == null && row.suggested_min_cents == null && row.suggested_max_cents == null) return row;
  // Sin el % de la organización no se convierte con uno por defecto (una con el 10 % se guardaría al 20 %): error.
  const { data, error } = await createAdminClient().from("organizations").select("service_pct").eq("id", row.org_id).maybeSingle();
  if (error || data?.service_pct == null) throw new Error("No se ha podido leer el % de servicio de la organización. Inténtalo de nuevo.");
  // Una campaña ya creada usa su % (fijado al crearla, 05/12/2026); el de la organización nueva solo si un borrador cambia
  // de organización (como campaigns_service_snapshot).
  const followsOrg = !current || (row.org_id !== current.org_id && ["draft", "pending_review", "pending_approval", "approved"].includes(current.status));
  const pct = followsOrg ? Number(data.service_pct) : await campaignServicePct(current.id, data.service_pct);
  return {
    ...row,
    budget_cents: row.budget_cents != null ? orgInputToNet(row.budget_cents, current?.budget_cents ?? null, pct) ?? row.budget_cents : null,
    suggested_min_cents: orgPriceInputToNet(row.suggested_min_cents, current?.suggested_min_cents ?? null, pct),
    suggested_max_cents: orgPriceInputToNet(row.suggested_max_cents, current?.suggested_max_cents ?? null, pct),
  };
}

const orgHref = (campaignId: string) => `${siteUrl()}/app/artista/campanas/${campaignId}`;

export async function createCampaign(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const p = createSchema.safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, LABELS);
  // Enviarla a la organización para aprobar es publicarla en su panel: con brief (#F12). Un borrador puede ir sin él.
  if (p.data.status === "pending_approval") {
    const noBrief = briefProblem(p.data.brief);
    if (noBrief) return { error: noBrief, fieldErrors: { brief: noBrief } };
  }
  // Fijar la bolsa es una decisión de dinero: el mismo permiso que cambiarla al editar (updateCampaign).
  if (p.data.budget_eur != null) {
    const deniedMoney = permissionError(s.profile, "money.adjust");
    if (deniedMoney) return { error: deniedMoney, fieldErrors: { budget_eur: "Hace falta «Mover dinero»: déjalo vacío para crearla sin presupuesto." } };
  }
  const noFormats = formatsProblem(p.data.formats);
  if (noFormats) return { error: noFormats, fieldErrors: { formats: noFormats } };
  // A4/A6 de la auditoría de Joan: sound de TikTok, artista, canción, presupuesto mínimo y un mes como mucho. Un
  // borrador puede ir incompleto (solo se comprueba lo escrito); al enviarlo a la organización, todo (el presupuesto,
  // si quien lo crea puede fijarlo: si no, lo vuelve a exigir la publicación).
  {
    const full = p.data.status === "pending_approval";
    const all = campaignRulesProblems(p.data, { minBudgetEur: (await getCampaignFlow()).min_budget_eur, requireBudget: full && !permissionError(s.profile, "money.adjust") });
    const filled = (k: string) => { const x = (p.data as Record<string, unknown>)[k]; return x != null && x !== ""; };
    const rules = full ? all : Object.fromEntries(Object.entries(all).filter(([k]) => filled(k)));
    const long = durationProblem(p.data.start_date, p.data.end_date);
    if (long) rules.end_date = long;
    if (firstProblem(rules)) return { error: firstProblem(rules)!, fieldErrors: rules };
  }
  p.data.sound_url = (await resolveSoundUrl(p.data.sound_url)) || undefined;
  if (isTikTokPostUrl(p.data.sound_url)) return { error: SOUND_IS_POST, fieldErrors: { sound_url: SOUND_IS_POST } };
  const sounds = await resolveFormatSounds(p.data.format_briefs, isTikTokPostUrl);
  if (sounds.post) return { error: SOUND_IS_POST, fieldErrors: { format_briefs: SOUND_IS_POST } };
  p.data.format_briefs = sounds.briefs;
  // El CPM fija lo que cobra cada creador: el mismo permiso que la bolsa. El CPM por formato (13/11/2026) lo pone
  // Ritmya: sin «Mover dinero» se crea con los de Parámetros (el formulario no deja cambiarlos).
  if (p.data.cpm_eur != null && p.data.cpm_mode !== "format") {
    const deniedMoney = permissionError(s.profile, "money.adjust");
    if (deniedMoney) return { error: deniedMoney, fieldErrors: { cpm_eur: "Hace falta «Mover dinero»: déjalo vacío para crearla sin CPM." } };
  }
  const admin = createAdminClient();
  const params = await getPricingParams();
  if (p.data.cpm_mode === "format" && permissionError(s.profile, "money.adjust")) Object.assign(p.data, { cpm_photo_trend: undefined, cpm_lipsync: undefined, cpm_dance_trend: undefined });
  // Presupuesto y precios por vídeo, como los ve el artista → en neto (moneyToNet).
  let row = { ...clean(p.data, params), status: p.data.status };
  try {
    row = await moneyToNet(row, null);
  } catch (e) {
    return { error: (e as Error).message };
  }
  const { data, error } = await admin.from("campaigns").insert({ ...row, max_videos_per_creator: 1, created_by: s.userId }).select("id").single();
  if (error || !data) return { error: dbErrorMessage(error, "No se pudo crear") };
  await audit(s.userId, "campaign.create", "campaign", data.id, { after: row });
  // El resultado del aviso se enseña en la ficha (no se pierde en la redirección) (#172).
  let aviso = "";
  if (p.data.status === "pending_approval") {
    const r = await notifyOrg(p.data.org_id, `Nueva campaña para aprobar: ${p.data.name}`, `hemos preparado la campaña «${p.data.name}». Entra en tu panel, revisa el brief y apruébala para que los creadores empiecen.`, orgHref(data.id), { wait: true, label: "Ver la campaña", template: "campaign.to_approve", context: { campaign_id: data.id } });
    aviso = `Campaña creada. ${mailsInfo(r, "persona(s) de la organización")}`;
  }
  // A13: si TikTok no abrió el enlace corto del sound, se dice en la ficha.
  if (p.data.sound_url && isShortTikTok(p.data.sound_url)) aviso = `${aviso ? `${aviso} ` : ""}${SOUND_NOT_RESOLVED}`;
  redirect(`/app/admin/campanas/${data.id}${aviso ? `?aviso=${encodeURIComponent(aviso)}` : ""}`);
}

export async function updateCampaign(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const raw = Object.fromEntries(formData);
  const id = uuid().safeParse(raw.id);
  if (!id.success) return { error: "Campaña no válida." };
  const p = updateSchema.safeParse(raw);
  if (!p.success) return invalid(p.error, LABELS);
  const admin = createAdminClient();
  const { data: before, error: readError } = await admin.from("campaigns").select("*").eq("id", id.data).maybeSingle();
  if (readError) return { error: dbErrorMessage(readError) };
  if (!before) return { error: "Campaña no encontrada." };
  const noFormats = formatsProblem(p.data.formats, before.formats ?? []);
  if (noFormats) return { error: noFormats, fieldErrors: { formats: noFormats } };
  if (p.data.sound_url && p.data.sound_url !== before.sound_url) {
    p.data.sound_url = (await resolveSoundUrl(p.data.sound_url)) || undefined;
    if (isTikTokPostUrl(p.data.sound_url)) return { error: SOUND_IS_POST, fieldErrors: { sound_url: SOUND_IS_POST } };
  }
  const sounds = await resolveFormatSounds(p.data.format_briefs, isTikTokPostUrl);
  if (sounds.post) return { error: SOUND_IS_POST, fieldErrors: { format_briefs: SOUND_IS_POST } };
  p.data.format_briefs = sounds.briefs;
  // A13: enlace corto del sound nuevo que TikTok no ha abierto: se guarda tal cual y se avisa.
  const soundShort = !!p.data.sound_url && p.data.sound_url !== before.sound_url && isShortTikTok(p.data.sound_url);
  let next = clean(p.data, await getPricingParams());
  try {
    next = await moneyToNet(next, before);
  } catch (e) {
    return { error: (e as Error).message };
  }
  // Con creadores aceptados o cargos, la campaña no cambia de organización (los cargos quedarían repartidos) (#163).
  if (next.org_id !== before.org_id) {
    const [{ count: acceptedApps }, { count: charges }] = await Promise.all([
      admin.from("campaign_applications").select("id", { count: "exact", head: true }).eq("campaign_id", id.data).eq("status", "accepted"),
      admin.from("org_transactions").select("id", { count: "exact", head: true }).eq("campaign_id", id.data),
    ]);
    if ((acceptedApps ?? 0) + (charges ?? 0) > 0) return { error: "Esta campaña ya tiene creadores aceptados o cargos: no puede cambiar de organización. Crea una campaña nueva para la otra organización." };
  }
  // Publicada (o enviada a la organización): las mismas reglas que al aplicar una propuesta de cambios de la
  // organización (decideChangeRequest) y que al publicarla (approveCampaignReview): brief completo, fin no pasado si
  // se cambia, fechas y orientaciones coherentes y no menos plazas que creadores aceptados.
  const published = ["approved", "active", "paused"].includes(before.status);
  if (published || before.status === "pending_approval") {
    const noBrief = briefProblem(next.brief);
    if (noBrief) return { error: noBrief, fieldErrors: { brief: noBrief } };
    // A4: sound de TikTok, artista, canción y presupuesto mínimo, solo en lo que se cambia (una campaña antigua puede
    // corregir otros datos). El presupuesto se compara en neto con el guardado; el mínimo, en lo que se escribe.
    if (before.kind !== "macro") {
      const rules = campaignRulesProblems(p.data, {
        minBudgetEur: (await getCampaignFlow()).min_budget_eur,
        requireBudget: false,
        previous: { sound_url: before.sound_url, artist_name: before.artist_name, song_title: before.song_title, budget_eur: next.budget_cents === before.budget_cents ? (p.data.budget_eur ?? null) : Number.NaN },
      });
      if (firstProblem(rules)) return { error: firstProblem(rules)!, fieldErrors: rules };
    }
  }
  if (published) {
    const { count: accepted, error: countError } = await admin.from("campaign_applications").select("id", { count: "exact", head: true }).eq("campaign_id", id.data).eq("status", "accepted");
    if (countError) return { error: dbErrorMessage(countError) };
    const bad = changeRequestError({ ...next, kind: before.kind }, accepted ?? 0, next.end_date !== before.end_date || next.start_date !== before.start_date);
    if (bad) return { error: `No se puede guardar: ${bad}` };
  }
  // Cambiar la bolsa es una decisión de dinero: el mismo permiso que forzar una ampliación (decideBudgetRequest).
  if (next.budget_cents !== before.budget_cents) {
    const deniedMoney = permissionError(s.profile, "money.adjust");
    if (deniedMoney) return { error: deniedMoney, fieldErrors: { budget_eur: "Hace falta «Mover dinero»." } };
  }
  if ((next.cpm_eur ?? null) !== (before.cpm_eur != null ? Number(before.cpm_eur) : null)) {
    const deniedMoney = permissionError(s.profile, "money.adjust");
    if (deniedMoney) return { error: deniedMoney, fieldErrors: { cpm_eur: "Hace falta «Mover dinero»." } };
  }
  // CPM por formato: cambiarlo baja las propuestas pendientes que pasen del nuevo máximo (campaigns_format_cpm_reprice).
  if ("cpm_by_format" in next && !sameFormatCpms(next.cpm_by_format, before.cpm_by_format) && before.cpm_by_format != null) {
    const deniedMoney = permissionError(s.profile, "money.adjust");
    if (deniedMoney) return { error: deniedMoney, fieldErrors: { formats: "Cambiar el CPM por formato exige «Mover dinero»." } };
  }
  // La bolsa se cambia aparte, con la campaña bloqueada (admin_set_campaign_budget): no puede quedar por debajo de lo
  // ya usado (gastado + vídeos en revisión, aprobados sin pagar y bonus reservados) aunque a la vez se apruebe o se
  // suba un vídeo (#F7). El resto de los datos se guarda después.
  const { budget_cents: nextBudget, ...rest } = next;
  let spentCents = 0;
  if (nextBudget !== before.budget_cents) {
    const { data: setData, error: setError } = await admin.rpc("admin_set_campaign_budget", { p_campaign: id.data, p_actor: s.userId, p_budget: nextBudget ?? undefined });
    if (setError) return setError.hint === "below_used" ? { error: dbErrorMessage(setError), fieldErrors: { budget_eur: "Menor que lo gastado o comprometido." } } : { error: dbErrorMessage(setError) };
    spentCents = Number((setData as { spent_cents?: number } | null)?.spent_cents ?? 0);
  }
  const { error } = await admin.from("campaigns").update(rest).eq("id", id.data);
  if (error) {
    // No se guarda a medias: si la bolsa ya había cambiado, vuelve a la de antes.
    if (nextBudget !== before.budget_cents) {
      const { error: undoError } = await admin.rpc("admin_set_campaign_budget", { p_campaign: id.data, p_actor: s.userId, p_budget: before.budget_cents ?? undefined });
      if (undoError) reportError("updateCampaign: deshacer la bolsa", undoError, { campaign: id.data });
    }
    return { error: dbErrorMessage(error) };
  }
  // Fin adelantado en una campaña publicada: los plazos abiertos de los creadores no pasan del nuevo fin (como
  // decideChangeRequest y accept_application).
  if (published && next.end_date && (!before.end_date || next.end_date < before.end_date)) {
    const endIso = madridDayEndIso(next.end_date);
    const { error: dlError } = await admin.from("campaign_applications").update({ deadline_at: endIso }).eq("campaign_id", id.data).eq("status", "accepted").gt("deadline_at", endIso);
    if (dlError) reportError("updateCampaign: recortar plazos", dlError, { campaign: id.data });
  }
  // Registro con lo que ha cambiado (antes → después), incluidas bolsa y organización (#158).
  await audit(s.userId, "campaign.update", "campaign", id.data, { before, after: next });
  let info: string | undefined;
  if (next.budget_cents != null && next.budget_cents !== before.budget_cents) {
    // Solo un aviso tras guardar: si no se puede leer el saldo, se dice en lugar de compararlo con 0 €.
    const balance = await orgBalance(next.org_id).catch(() => null);
    if (balance == null) info = "Guardado, pero no se ha podido leer el saldo de la organización para compararlo con el presupuesto.";
    else if (next.budget_cents - spentCents > balance) info = `Ojo: lo que queda de presupuesto (${formatMoney(next.budget_cents - spentCents)}) supera el saldo de la organización (${formatMoney(balance)}).`;
  }
  revalidatePath(`/app/admin/campanas/${id.data}`);
  revalidatePath("/app/admin/campanas");
  revalidatePath("/app/artista", "layout");
  revalidatePath("/app/creador/campanas");
  if (soundShort) info = `${info ? `${info} ` : ""}${SOUND_NOT_RESOLVED}`;
  return { ok: true, info };
}

/** Suma dos resultados de envíos (para un solo «Aviso enviado a N creador(es)»). */
function mergeResults(a: Awaited<ReturnType<typeof sendEmails>>, b: Awaited<ReturnType<typeof sendEmails>>) {
  return { sent: a.sent + b.sent, total: a.total + b.total, failed: a.failed + b.failed, skipped: a.skipped + b.skipped, errors: [...new Set([...a.errors, ...b.errors])] };
}

/** Avisa por correo, uno detrás de otro, a una lista de creadores (por id); sin las cuentas anonimizadas. */
async function notifyCreators(ids: string[], campaign: { id: string; name: string }, text: string) {
  if (!ids.length) return { sent: 0, total: 0, failed: 0, skipped: 0, errors: [] as string[] };
  const admin = createAdminClient();
  const unique = [...new Set(ids)];
  const [{ data: users }, { data: cs }] = await Promise.all([admin.rpc("auth_users_by_ids", { p_ids: unique }), admin.from("creators").select("user_id, display_name").in("user_id", unique)]);
  const names = new Map((cs ?? []).map((c) => [c.user_id, c.display_name ?? "creador"]));
  return sendEmails(
    (users ?? []).flatMap((u) => {
      const to = deliverableEmail(u.email);
      return to ? [campaignStatusMail(to, names.get(u.id) ?? "creador", campaign.name, text, `${siteUrl()}/app/creador/campanas`)] : [];
    }),
    { campaign_id: campaign.id },
  );
}

/**
 * Cambia el estado con la máquina de estados del servidor (#165): transición permitida, condicionada al estado
 * leído (dos admins a la vez no se pisan), «aprobar» deja constancia en org_decided_by, y pausar, cancelar o
 * terminar dejan coherentes propuestas y vídeos y avisan a los afectados.
 */
function revalidateAfterStatus(id: string) {
  revalidatePath(`/app/admin/campanas/${id}`);
  revalidatePath("/app/admin/campanas");
  revalidatePath("/app/admin");
  revalidatePath("/app/artista", "layout");
  revalidatePath("/app/creador", "layout");
}

export async function setCampaignStatus(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const p =z.object({ id: uuid(), status: z.enum(["draft", "pending_review", "pending_approval", "approved", "active", "paused", "finished", "cancelled"]), reason: z.string().trim().max(500).optional() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error);
  const to = p.data.status as CampaignStatus;
  const admin = createAdminClient();
  const { data: c, error: readError } = await admin.from("campaigns").select("id, name, org_id, status, brief, end_date, budget_cents, trend_by_ritmya, kind, sound_url, artist_name, song_title").eq("id", p.data.id).maybeSingle();
  if (readError) return { error: dbErrorMessage(readError) };
  if (!c) return { error: "Campaña no encontrada." };
  const from = c.status as CampaignStatus;
  if (from === to) return { error: `La campaña ya está «${CAMPAIGN_STATUS[to].label}».` };
  if (!canTransition(from, to)) return { error: `No se puede pasar de «${CAMPAIGN_STATUS[from].label}» a «${CAMPAIGN_STATUS[to].label}».` };
  // Cancelar o terminar una campaña publicada: las mismas funciones que usa la organización (auditoría 15/11/2026), con
  // la organización bloqueada frente a aprobaciones a la vez, el motivo para los creadores y el registro «por el admin».
  const actor = { id: s.userId, name: s.profile.full_name || s.email, email: s.email };
  const published = from === "approved" || from === "active" || from === "paused";
  if (to === "cancelled" && from !== "draft") {
    if ((p.data.reason ?? "").length < 3) return { error: "Escribe el motivo de la cancelación: se lo enviamos a los creadores.", fieldErrors: { reason: "Obligatorio para cancelar." } };
    const r = await closeCampaign(actor, "admin", c.id, p.data.reason!);
    if (!r.ok) return { error: r.error };
    revalidateAfterStatus(c.id);
    return { ok: true, info: r.info };
  }
  if (to === "finished" && published) {
    const r = await finishCampaign(actor, c.id, "admin");
    if (!r.ok) return { error: r.error };
    revalidateAfterStatus(c.id);
    return { ok: true, info: r.info };
  }
  // Publicarla (aprobarla en nombre de la organización o enviársela para aprobar) exige brief (#F12).
  if (to === "approved" || to === "pending_approval") {
    const noBrief = briefProblem(c.brief);
    if (noBrief) return { error: c.trend_by_ritmya ? "Ritmya tiene que crear el trend: escribe el brief en «Datos de la campaña» antes de publicarla." : `${noBrief} Complétalo en «Datos de la campaña».` };
  }
  // Aprobarla en nombre de la organización: como al publicar una propuesta (approveCampaignReview), con la fecha de
  // fin ya pasada nadie podría apuntarse.
  if (to === "approved" && c.end_date && c.end_date < todayMadrid()) return { error: "La fecha de fin ya ha pasado: cámbiala en «Datos de la campaña» antes de aprobarla." };
  // A4: no se publica sin sound de TikTok, artista, canción y el presupuesto mínimo.
  if (to === "approved" || to === "pending_approval") {
    const bad = await publishRulesProblem(c);
    if (bad) return { error: `${bad} Complétalo en «Datos de la campaña».` };
  }
  // Pregunta 4 de Codex: con los datos fiscales, o dentro de los 7 días desde el alta.
  if (to === "approved" && !published) {
    const badBilling = await billingPublishProblem(c.org_id, "admin");
    if (badBilling) return { error: badBilling };
  }
  const now = new Date().toISOString();
  const closing = to === "cancelled" || to === "finished";
  // Cancelada: no se puede aprobar nada; terminada: se pueden revisar los enviados, pero no reenviar cambios.
  const videoStatuses: VideoStatus[] = to === "cancelled" ? ["submitted", "changes_requested"] : ["changes_requested"];
  // Quién está dentro o pendiente y qué vídeos se cierran se lee ANTES de cambiar el estado: al cancelar, el trigger
  // campaigns_on_status ya da de baja a los aceptados y rechaza propuestas y vídeos pendientes, y después no
  // quedaría nadie a quien avisar ni nada que contar.
  const [{ data: openApps, error: appsError }, { data: openVideos, error: videosError }] = await Promise.all([
    admin.from("campaign_applications").select("creator_id, status").eq("campaign_id", c.id).in("status", ["accepted", "requested", "countered"]),
    closing ? admin.from("campaign_videos").select("id").eq("campaign_id", c.id).in("status", videoStatuses) : Promise.resolve({ data: [] as { id: string }[], error: null }),
  ]);
  if (appsError || videosError) return { error: dbErrorMessage(appsError ?? videosError) };
  const acceptedIds = (openApps ?? []).filter((a) => a.status === "accepted").map((a) => a.creator_id);
  const pendingCreators = closing ? (openApps ?? []).filter((a) => a.status !== "accepted").map((a) => a.creator_id) : [];
  // Pausar y reanudar van por set_campaign_pause, como en el panel de la organización: la pausa queda como «pausada
  // por Ritmya» (paused_by = 'admin') y, al reanudar sin creadores aceptados, vuelve a «Aprobada» (no a «En marcha»).
  const pauseOrResume = to === "paused" || (from === "paused" && to === "active");
  let applied: CampaignStatus = to;
  if (pauseOrResume) {
    const { data: res, error } = await admin.rpc("set_campaign_pause", { p_campaign: c.id, p_actor: s.userId, p_by: "admin", p_pause: to === "paused" });
    if (error) return { error: dbErrorMessage(error) };
    applied = ((res as { status?: string } | null)?.status ?? to) as CampaignStatus;
  } else {
    const patch: { status: CampaignStatus; org_decided_by?: string; org_decided_at?: string } = { status: to };
    if (to === "approved") Object.assign(patch, { org_decided_by: s.userId, org_decided_at: now });
    const { data: rows, error } = await admin.from("campaigns").update(patch).eq("id", c.id).eq("status", from).select("id");
    if (error) return { error: dbErrorMessage(error) };
    if (!rows?.length) return { error: "La campaña acaba de cambiar de estado. Recarga la página." };
  }

  // Efectos en propuestas y vídeos (al cancelar ya los ha aplicado el trigger; estas actualizaciones no encuentran nada).
  const effects: Record<string, number> = {};
  if (closing) {
    const note = to === "cancelled" ? "Campaña cancelada" : "Campaña terminada";
    const { error: e1 } = await admin.from("campaign_applications").update({ status: "rejected", counter_note: note, decided_by: s.userId, decided_at: now }).eq("campaign_id", c.id).in("status", ["requested", "countered"]);
    checked("estado de campaña: propuestas", { error: e1 });
    effects.applications_rejected = pendingCreators.length;
    if (to === "cancelled") effects.creators_removed = acceptedIds.length;
    const { error: e2 } = await admin.from("campaign_videos").update({ status: "rejected", org_comment: note, decided_by: s.userId, decided_at: now }).eq("campaign_id", c.id).in("status", videoStatuses);
    checked("estado de campaña: vídeos", { error: e2 });
    effects.videos_rejected = openVideos?.length ?? 0;
  }
  // La pausa y la reanudación ya quedan en el registro por set_campaign_pause.
  if (!pauseOrResume) await audit(s.userId, "campaign.status", "campaign", c.id, { from, to, ...effects });

  // Avisos.
  const info: string[] = [];
  // Primera publicación: notificación a todos los creadores aprobados (21/11/2026). Mira el estado real al enviarla.
  if ((to === "approved" || to === "active") && !published) after(() => announceCampaign(c.id));
  if (applied !== to) info.push(`Sin creadores aceptados: vuelve a «${CAMPAIGN_STATUS[applied].label}».`);
  // Organización en pausa: no entra nadie ni corren sus plazos aunque la campaña esté publicada.
  if (to === "approved" || to === "active" || to === "pending_approval") {
    const { data: o } = await admin.from("organizations").select("status").eq("id", c.org_id).maybeSingle();
    if (o?.status === "paused") info.push("Ojo: la organización está en pausa; mientras lo esté, la campaña no admite creadores ni corren sus plazos.");
  }
  // Como al publicar una propuesta (approveCampaignReview): si la bolsa supera el saldo libre + el crédito, se avisa.
  if (to === "approved" && c.budget_cents != null) {
    const [{ data: free, error: freeError }, { data: org }] = await Promise.all([admin.rpc("org_free_balance", { p_org: c.org_id }), admin.from("organizations").select("credit_limit_cents").eq("id", c.org_id).maybeSingle()]);
    const credit = org?.credit_limit_cents ?? 0;
    if (!freeError && free != null && Number(free) + credit < 0) info.push(`El presupuesto (${formatMoney(c.budget_cents)}) supera su saldo libre${credit ? " y el crédito permitido" : ""}: la diferencia queda pendiente de ingresar (su saldo quedará en negativo).`);
  }
  if (to === "pending_approval") {
    info.push(mailsInfo(await notifyOrg(c.org_id, `Campaña para aprobar: ${c.name}`, `la campaña «${c.name}» está lista para tu revisión. Entra en tu panel, mira el brief y apruébala.`, orgHref(c.id), { wait: true, panel: false, label: "Ver la campaña", template: "campaign.to_approve", context: { campaign_id: c.id } }), "persona(s) de la organización"));
  } else if (to === "approved") {
    info.push(mailsInfo(await notifyOrg(c.org_id, `Campaña aprobada: ${c.name}`, `Ritmya ha aprobado en vuestro nombre la campaña «${c.name}». Los creadores ya pueden apuntarse. Si algo no os encaja, escribidnos.`, orgHref(c.id), { wait: true, panel: false, label: "Ver la campaña", template: "campaign.approved_by_admin", context: { campaign_id: c.id } }), "persona(s) de la organización"));
  } else if (to === "paused" || to === "finished" || to === "cancelled" || (to === "active" && from === "paused")) {
    const texts: Record<string, [string, string]> = {
      paused: [`La campaña «${c.name}» está en pausa: de momento no se pueden subir vídeos nuevos. Te avisaremos cuando se reanude.`, `hemos pausado la campaña «${c.name}»: no entran creadores nuevos ni se suben vídeos hasta que se reanude.`],
      active: [`La campaña «${c.name}» vuelve a estar en marcha: ya puedes subir tus vídeos.`, `hemos reanudado la campaña «${c.name}».`],
      finished: [`La campaña «${c.name}» ha terminado. Los vídeos que ya enviaste se revisan igualmente; los aprobados se mantienen.`, `la campaña «${c.name}» ha terminado. Aún podéis revisar los vídeos que estaban enviados.`],
      cancelled: [`La campaña «${c.name}» se ha cancelado. Los vídeos ya aprobados se mantienen y cobras lo acordado; los pendientes no se revisarán.`, `la campaña «${c.name}» se ha cancelado.`],
    };
    const [toCreator, toOrg] = texts[to];
    // El aviso del panel lo crea el trigger campaigns_on_status: aquí solo van los correos (panel: false).
    // Quien solo tenía una propuesta (ya rechazada al cerrar) no ha enviado vídeos: recibe un texto sin ellos.
    const toPending = to === "finished" ? `La campaña «${c.name}» ha terminado y tu propuesta ya no sigue adelante. Sigue atento: hay campañas nuevas cada semana.` : to === "cancelled" ? `La campaña «${c.name}» se ha cancelado y tu propuesta ya no sigue adelante. Sigue atento: hay campañas nuevas cada semana.` : toCreator;
    const onlyPending = pendingCreators.filter((id) => !acceptedIds.includes(id));
    const r1 = mergeResults(await notifyCreators(acceptedIds, c, toCreator), await notifyCreators(onlyPending, c, toPending));
    const r2 = await notifyOrg(c.org_id, `Campaña «${c.name}»: ${CAMPAIGN_STATUS[to].label.toLowerCase()}`, toOrg, orgHref(c.id), { wait: true, panel: false, label: "Ver la campaña", template: "campaign.status", context: { campaign_id: c.id } });
    info.push(mailsInfo(r1, "creador(es)"), mailsInfo(r2, "persona(s) de la organización"));
  }
  if (effects.applications_rejected) info.push(`${effects.applications_rejected} propuesta(s) pendiente(s) rechazada(s).`);
  if (effects.creators_removed) info.push(`${effects.creators_removed} creador(es) dado(s) de baja de la campaña.`);
  if (effects.videos_rejected) info.push(`${effects.videos_rejected} vídeo(s) sin aprobar cerrado(s).`);
  revalidatePath(`/app/admin/campanas/${c.id}`);
  revalidatePath("/app/admin/campanas");
  revalidatePath("/app/admin");
  revalidatePath("/app/artista", "layout");
  revalidatePath("/app/creador", "layout");
  return { ok: true, info: info.join(" ") || undefined };
}

/**
 * Borrar una campaña (siempre se puede pedir, reunión del 10/11/2026). Sin nada dentro se borra directamente. Con
 * propuestas, vídeos o dinero, la primera llamada explica qué tiene (`confirm`, `force`) y la segunda (`force`) la
 * cancela con el flujo de siempre (avisos a creadores, vídeos en revisión cerrados) y la borra con sus propuestas y
 * vídeos. Con pagos o cargos no se puede borrar (se conservan por ley, #19): queda cancelada con su historial.
 */
export async function deleteCampaign(id: string, force = false): Promise<ActionState & { force?: boolean }> {
  const s = await requireRole("admin");
  // Borrar es definitivo: mismo permiso que borrar organizaciones (#348).
  const denied = permissionError(s.profile, "org.delete");
  if (denied) return { error: denied };
  if (!uuid().safeParse(id).success) return { error: "Campaña no válida." };
  const { campaignForceEffect, campaignPending, describeCampaignPending, forceRemoveCampaign } = await import("@/lib/admin-deletion");
  const admin = createAdminClient();
  const [pend, { data: c, error: e1 }] = await Promise.all([campaignPending(id), admin.from("campaigns").select("name, org_id, status, budget_cents, created_at").eq("id", id).maybeSingle()]);
  // Si un recuento falla no se sabe si tiene historial: no se borra (#348).
  if (!pend.ok) return { error: pend.error };
  if (e1) return { error: dbErrorMessage(e1) };
  const p = pend.p;
  if (!p || !c) return { error: "Campaña no encontrada." };
  // Una campaña abierta se cancela antes de borrarla (avisos a creadores y vídeos en revisión cerrados): cancelar y
  // decidir vídeos es de «Gestionar campañas», como en setCampaignStatus.
  if (p.open) {
    const manage = permissionError(s.profile, "platform.manage");
    if (manage) return { error: manage };
  }
  const what = describeCampaignPending(p);
  // Con dinero y ya cerrada no hay nada más que hacer.
  if (p.hasMoney && !p.open) return { error: `No se puede borrar: tiene ${what}, que hay que conservar por ley. Ya está ${p.status === "cancelled" ? "cancelada" : "terminada"} y se queda así, con su historial.` };
  if (what && !force) return { force: true, confirm: `Tiene ${what}. ${campaignForceEffect(p)}` };
  const r = await forceRemoveCampaign({ id: s.userId, name: s.profile.full_name || "Ritmya", email: s.email }, id, "Ritmya ha retirado la campaña.");
  if (!r.ok) return { error: r.error };
  await audit(s.userId, r.mode === "deleted" ? "campaign.delete" : "campaign.delete_kept", "campaign", id, { snapshot: c, forced: force, pending: what || null, mode: r.mode });
  revalidatePath("/app/admin/campanas");
  revalidatePath("/app/admin");
  revalidatePath("/app/artista", "layout");
  revalidatePath("/app/creador", "layout");
  if (r.mode === "deleted") redirect("/app/admin/campanas");
  revalidatePath(`/app/admin/campanas/${id}`);
  return { ok: true, info: `${r.mode === "cancelled" ? "Campaña cancelada" : "La campaña sigue como estaba"}: no se puede borrar del todo porque tiene pagos o cargos que hay que conservar por ley. ${r.info ?? ""}`.trim() };
}

export async function decideApplicationAdmin(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const p = z.object({ id: uuid(), campaign_id: uuid(), action: z.enum(["accept", "counter", "reject"]), counter_eur: optionalNumber(z.number().min(1).max(100000)), note: z.string().trim().max(500).optional(), expected_cents: optionalInt(1, 1_000_000_000) }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, LABELS);
  const d = p.data;
  // La propuesta tiene que ser de esa campaña (#157).
  const { data: app } = await createAdminClient().from("campaign_applications").select("campaign_id, campaigns(organizations(service_pct))").eq("id", d.id).maybeSingle();
  if (!app || app.campaign_id !== d.campaign_id) return { error: "Esa propuesta no es de esta campaña." };
  if (d.action === "counter" && d.counter_eur == null) return { error: "Indica la contraoferta en euros.", fieldErrors: { counter_eur: "Obligatoria." } };
  // La contraoferta se escribe como la ve el artista (con su % de servicio) y se guarda en neto, como la suya.
  const shown = Math.round((d.counter_eur ?? 0) * 100);
  const pct = await campaignServicePct(app.campaign_id, Number(app.campaigns?.organizations?.service_pct ?? 0));
  const r = await decideApplication(s.userId, "admin", d.id, d.action === "counter" ? { action: "counter", counter_cents: fromOrgPriceExact(shown, pct), shown_cents: shown, note: d.note } : d.action === "reject" ? { action: "reject", note: d.note } : { action: "accept" }, d.action === "accept" ? (d.expected_cents ?? null) : null);
  if (!r.ok) return { error: r.error };
  revalidatePath(`/app/admin/campanas/${d.campaign_id}`);
  revalidatePath("/app/artista", "layout");
  revalidatePath("/app/creador/campanas");
  return { ok: true, info: r.info };
}

export async function reviewVideoAdmin(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const p = z.object({ id: uuid(), campaign_id: uuid(), status: z.enum(["approved", "changes_requested", "rejected"]), comment: z.string().trim().max(1000).optional() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error);
  const { data: v } = await createAdminClient().from("campaign_videos").select("campaign_id").eq("id", p.data.id).maybeSingle();
  if (!v || v.campaign_id !== p.data.campaign_id) return { error: "Ese vídeo no es de esta campaña." };
  // Aprobar genera el pago al creador y el cargo a la organización.
  if (p.data.status === "approved") {
    const deniedMoney = permissionError(s.profile, "money.adjust");
    if (deniedMoney) return { error: deniedMoney };
  }
  const r = await reviewVideo(s.userId, "admin", p.data.id, p.data.status, p.data.comment);
  if (!r.ok) return { error: r.error };
  revalidatePath(`/app/admin/campanas/${p.data.campaign_id}`);
  revalidatePath("/app/artista", "layout");
  revalidatePath("/app/creador", "layout");
  return { ok: true, info: r.info };
}

export async function duplicateCampaign(id: string): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  if (!uuid().safeParse(id).success) return { error: "Campaña no válida." };
  const admin = createAdminClient();
  const { data: c, error: readError } = await admin.from("campaigns").select("*").eq("id", id).maybeSingle();
  if (readError) return { error: dbErrorMessage(readError) };
  if (!c) return { error: "No encontrada" };
  // La copia empieza de cero: sin decisiones, pausa, revisión, envío ni motivo de cierre de la original.
  const {
    id: _id, created_at: _ca, updated_at: _ua, org_note: _n, org_decided_at: _da, org_decided_by: _db,
    paused_by: _pb, paused_at: _pa, review_note: _rn, submitted_by: _sb, submitted_at: _sa, closed_reason: _cr,
    // La cuota de servicios es de la campaña original (se cobra al publicarla): la copia no la hereda.
    service_fee_cents: _sf, service_fees: _sfs,
    ...rest
  } = c;
  void _id; void _ca; void _ua; void _n; void _da; void _db; void _pb; void _pa; void _rn; void _sb; void _sa; void _cr; void _sf; void _sfs;
  // Fijar la bolsa exige «Mover dinero» (como al crear o editar): sin él, la copia sale sin bolsa.
  const keepBudget = c.budget_cents == null || hasPermission(s.profile, "money.adjust");
  const { data, error } = await admin.from("campaigns").insert({ ...rest, ...(keepBudget ? {} : { budget_cents: null }), max_videos_per_creator: 1, name: `${c.name} (copia)`, status: "draft", created_by: s.userId }).select("id").single();
  if (error || !data) return { error: dbErrorMessage(error, "No se pudo duplicar") };
  await audit(s.userId, "campaign.duplicate", "campaign", data.id, { from: id, name: c.name, budget_dropped: !keepBudget });
  const aviso = keepBudget ? "" : `Copia creada sin presupuesto (la original tenía ${formatMoney(c.budget_cents ?? 0)}): fijarla exige el permiso «Mover dinero».`;
  redirect(`/app/admin/campanas/${data.id}${aviso ? `?aviso=${encodeURIComponent(aviso)}` : ""}`);
}

export async function removeCreatorAdmin(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const p = z.object({ id: uuid(), campaign_id: uuid(), reason: z.string().trim().min(3, "Escribe el motivo: lo verá el creador.").max(500) }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, LABELS);
  const { data: app } = await createAdminClient().from("campaign_applications").select("campaign_id").eq("id", p.data.id).maybeSingle();
  if (!app || app.campaign_id !== p.data.campaign_id) return { error: "Ese creador no está en esta campaña." };
  const r = await removeCreatorFromCampaign(s.userId, "admin", p.data.id, p.data.reason);
  if (!r.ok) return { error: r.error };
  revalidatePath(`/app/admin/campanas/${p.data.campaign_id}`);
  revalidatePath("/app/artista", "layout");
  revalidatePath("/app/creador", "layout");
  return { ok: true };
}

/**
 * Aviso o penalización a un creador. La penalización resta dinero: exige «Mover dinero», lo hace un admin y queda en Actividad (sin doble aprobación, AD9),
 * y lleva el request_id del formulario, así que un doble clic no resta dos veces.
 */
export async function strikeAdmin(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const p = z.object({ creator_id: uuid(), campaign_id: z.union([z.literal(""), uuid()]).optional(), kind: z.enum(["warning", "penalty"]), reason: z.string().trim().min(3, "Escribe el motivo.").max(500), amount_eur: optionalNumber(z.number().min(0).max(100000)), request_id: uuid().optional() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, LABELS);
  const d = p.data;
  if (d.kind === "penalty") {
    const deniedMoney = permissionError(s.profile, "money.adjust");
    if (deniedMoney) return { error: deniedMoney };
    const cents = d.amount_eur != null ? Math.round(d.amount_eur * 100) : 0;
    if (cents <= 0) return { error: "Indica el importe de la penalización.", fieldErrors: { amount_eur: "Obligatorio." } };
    const input = { creator_id: d.creator_id, campaign_id: d.campaign_id || null, reason: d.reason, cents, request_id: d.request_id ?? null };
    return execStrikePenalty(s.userId, input);
  }
  const r = await issueStrike(s.userId, "admin", { creator_id: d.creator_id, campaign_id: d.campaign_id || null, kind: "warning", reason: d.reason });
  if (!r.ok) return { error: r.error };
  if (d.campaign_id) revalidatePath(`/app/admin/campanas/${d.campaign_id}`);
  revalidatePath(`/app/admin/creadores/${d.creator_id}`);
  revalidatePath("/app/creador", "layout");
  return { ok: true, info: `Lleva ${r.count} aviso(s)/penalización(es).` };
}


/* ---------- En nombre de un creador (decisiones del 07/11/2026: desde admin se puede todo y se ve que fue Ritmya) ---------- */

/** Busca un creador por email o por su @ en alguna red. */
async function findCreator(who: string): Promise<{ id: string; name: string } | null> {
  const admin = createAdminClient();
  const q = who.trim().replace(/^@/, "").toLowerCase();
  if (!q) return null;
  if (q.includes("@")) {
    const { findAccountByEmail } = await import("@/lib/admin-users");
    const acc = await findAccountByEmail(q).catch(() => null);
    if (acc?.role !== "creator") return null;
    const { data } = await admin.from("creators").select("user_id, display_name").eq("user_id", acc.id).maybeSingle();
    return data ? { id: data.user_id, name: data.display_name ?? q } : null;
  }
  // El @ exacto (sin distinguir mayúsculas): «_» y «%» son comodines en ILIKE y «ana_b» encontraría a «ana.b». Si el
  // mismo @ es de dos creadores (en redes distintas), no se adivina cuál.
  const { data: accs, error } = await admin.from("creator_accounts").select("creator_id").ilike("handle", q.replace(/[\\%_]/g, (m) => `\\${m}`)).limit(20);
  if (error) throw new Error(dbErrorMessage(error));
  const ids = [...new Set((accs ?? []).map((a) => a.creator_id))];
  if (ids.length !== 1) return null;
  const acc = { creator_id: ids[0] };
  const { data: c } = await admin.from("creators").select("user_id, display_name").eq("user_id", acc.creator_id).maybeSingle();
  return c ? { id: c.user_id, name: c.display_name ?? q } : null;
}

/** Presenta la propuesta de un creador a una campaña en su nombre (el creador y el artista ven que la envió Ritmya). */
export async function proposeForCreatorAdmin(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const p = z.object({ campaign_id: uuid(), who: z.string().trim().min(2).max(120), price_eur: requiredNumber(z.number().min(1).max(100000)), note: z.string().trim().max(300).optional(), format: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.enum(FORMATS).optional()), platform: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.string().max(20).optional()) }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, { who: "Creador", price_eur: "Precio", format: "Formato", platform: "Red" });
  const creator = await findCreator(p.data.who);
  if (!creator) return { error: "No encontramos a ese creador (o ese @ es de varios): escribe su email o su @.", fieldErrors: { who: "No encontrado." } };
  const admin = createAdminClient();
  const [{ data: camp }, { data: prevApp }, { data: who }] = await Promise.all([
    admin.from("campaigns").select("platforms, organizations(service_pct)").eq("id", p.data.campaign_id).maybeSingle(),
    admin.from("campaign_applications").select("platform, status").eq("campaign_id", p.data.campaign_id).eq("creator_id", creator.id).maybeSingle(),
    admin.from("creators").select("birth_date").eq("user_id", creator.id).maybeSingle(),
  ]);
  if (!camp) return { error: "Campaña no encontrada." };
  // 18 años o más también cuando Ritmya propone en su nombre (C3 de la auditoría de Joan).
  if (!prevApp) {
    const age = ageCheck(who?.birth_date);
    if (age !== "ok") return { error: age === "missing" ? `${creator.name} no tiene fecha de nacimiento: añádela en su ficha (18 años o más) antes de apuntarle.` : `${creator.name} es menor de edad: no se le puede apuntar a campañas.`, fieldErrors: { who: "Sin edad comprobada." } };
  }
  // Red (auditoría 15/11/2026: antes siempre TikTok): la elegida, la de su propuesta anterior o la única de la campaña.
  const nets = camp.platforms ?? ["tiktok"];
  const platform = p.data.platform ?? prevApp?.platform ?? (nets.length === 1 ? nets[0] : null);
  if (!platform || !(nets as string[]).includes(platform)) return { error: "Elige en qué red propone.", fieldErrors: { platform: "Obligatoria." } };
  // El precio se escribe como lo ve el artista (con su servicio dentro), igual que la contraoferta, y se guarda en neto.
  const net = fromOrgPrice(Math.round(p.data.price_eur * 100), await campaignServicePct(p.data.campaign_id, Number(camp.organizations?.service_pct ?? 0)));
  const message = `Propuesta enviada por Ritmya en tu nombre.${p.data.note ? ` ${p.data.note}` : ""}`;
  const { error } = await admin.rpc("apply_to_campaign", { p_creator: creator.id, p_campaign: p.data.campaign_id, p_cents: net, p_message: message, p_format: p.data.format, p_platform: platform as never });
  // Ya participa o ya participó: se dice qué botón usar en vez de dejarlo en un error (29/12/2026).
  if (error?.hint === "already_participated") return { error: `${creator.name} ya participó en esta campaña: búscalo en «Propuestas › Cerradas» y usa «Meter en la campaña».` };
  if (error && prevApp?.status === "accepted") return { error: `${creator.name} ya está dentro: usa «Ofrecer otro vídeo» en su fila de «Creadores».` };
  if (error) return { error: dbErrorMessage(error) };
  await audit(s.userId, "application.created_by_admin", "campaign", p.data.campaign_id, { creator_id: creator.id, price_cents: net, shown_cents: Math.round(p.data.price_eur * 100), platform });
  revalidatePath(`/app/admin/campanas/${p.data.campaign_id}`);
  revalidatePath("/app/creador/campanas");
  revalidatePath("/app/artista", "layout");
  return { ok: true, info: `Propuesta de ${creator.name} enviada. La verá como enviada por Ritmya.` };
}

/**
 * Plazo y formato de un creador dentro (21/12/2026: desde admin no se bloquea nada para siempre). El admin pone el plazo
 * para entregar el vídeo que quiera (cuantas veces quiera, también si ya venció: vuelve a estar en plazo y la salida
 * automática cuenta desde el nuevo) y cambia su formato a otro de la campaña (p. ej. de lip sync a fotos, para que
 * pueda pegar el enlace de su publicación de fotos). No cambia el precio acordado.
 */
export async function adjustApplicationAdmin(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const p = z.object({
    id: uuid(),
    campaign_id: uuid(),
    deadline: z.string().trim().max(20).optional(),
    format: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.enum(FORMATS).optional()),
  }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, { deadline: "Plazo", format: "Formato" });
  const admin = createAdminClient();
  const { data: app } = await admin.from("campaign_applications").select("id, campaign_id, creator_id, status, deadline_at, format").eq("id", p.data.id).maybeSingle();
  if (!app || app.campaign_id !== p.data.campaign_id) return { error: "Ese creador no está en esta campaña." };
  if (app.status !== "accepted") return { error: "Solo se cambia el plazo o el formato de un creador que está dentro." };
  const { madridLocalToIso } = await import("@/lib/events");
  const deadline = p.data.deadline ? madridLocalToIso(p.data.deadline) : null;
  if (p.data.deadline && !deadline) return { error: "Escribe una fecha y hora válidas.", fieldErrors: { deadline: "No válida." } };
  if (deadline && new Date(deadline) <= new Date()) return { error: "El nuevo plazo tiene que ser posterior a ahora.", fieldErrors: { deadline: "Ya ha pasado." } };
  const patch: { deadline_at?: string; deadline_extended_at?: null; format?: Format } = {};
  // Sin marcar «ya se le dio más tiempo»: si vuelve a vencer, el artista aún puede darle su prórroga.
  if (deadline && deadline !== app.deadline_at) Object.assign(patch, { deadline_at: deadline, deadline_extended_at: null });
  if (p.data.format && p.data.format !== app.format) patch.format = p.data.format;
  if (!Object.keys(patch).length) return { error: "No has cambiado nada." };
  const { error } = await admin.from("campaign_applications").update(patch).eq("id", app.id).eq("status", "accepted");
  if (error) return { error: dbErrorMessage(error) };
  await audit(s.userId, "application.adjusted_by_admin", "campaign", app.campaign_id, { application_id: app.id, creator_id: app.creator_id, from: { deadline_at: app.deadline_at, format: app.format }, to: patch });
  revalidatePath(`/app/admin/campanas/${app.campaign_id}`);
  revalidatePath("/app/artista", "layout");
  revalidatePath("/app/creador", "layout");
  return { ok: true, info: "Guardado. El creador ya lo ve en su campaña." };
}

/** Envía el enlace del vídeo publicado de un creador en su nombre (queda marcado «Enviado por Ritmya en tu nombre»). */
export async function sendVideoLinkAdmin(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const p = z.object({ campaign_id: uuid(), creator_id: uuid(), url: z.string().trim().min(10).max(400) }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, { url: "Enlace" });
  const { sendVideoLink } = await import("@/lib/video-link");
  const r = await sendVideoLink(p.data.creator_id, p.data.campaign_id, p.data.url, { kind: "admin", actorId: s.userId });
  if (!r.ok) return { error: r.error ?? "No se ha podido enviar." };
  await audit(s.userId, "video.link_by_admin", "campaign", p.data.campaign_id, { creator_id: p.data.creator_id, video_id: r.videoId ?? null });
  return { ok: true, info: "Enlace enviado en su nombre. Queda en revisión: al darle el visto bueno se comprueba la publicación." };
}
