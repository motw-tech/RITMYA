"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCommissions, getPanelContent } from "@/lib/config";
import { adminEmails, contactNotificationMail, sendEmail } from "@/lib/email";
import { fetchTikTokBio, normalizeHandle, profileUrl } from "@/lib/scraping/apify";
import { knownNiches } from "@/lib/niches";
import { formatMoney } from "@/lib/pricing";
import { siteUrl, supabasePublicEnv } from "@/lib/env";
import { checked, dbErrorMessage, logActivity, reportError } from "@/lib/db";
import type { Json, Platform, TablesInsert, TablesUpdate } from "@/lib/database.types";

/*
 * Acciones del panel del creador. La RLS solo le deja escribir directamente su perfil (columnas no sensibles),
 * sus datos fiscales y sus grabaciones de estadísticas pendientes. Todo lo demás (cuentas, propuestas, vídeos,
 * cobros) se valida aquí y se escribe con la service role o con funciones RPC transaccionales.
 */

export interface Result<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}

const fail = <T = undefined,>(error: string): Result<T> => ({ ok: false, error });
const log = logActivity;

/* ---------- Estadísticas ---------- */
export async function registerStatsUpload(input: { path: string; note?: string }): Promise<Result> {
  const s = await requireRole("creator");
  const p = z.object({ path: z.string().min(5).max(300), note: z.string().trim().max(500).optional() }).safeParse(input);
  if (!p.success) return fail("Archivo no válido.");
  if (!p.data.path.startsWith(`${s.userId}/stats/`)) return fail("Ruta no permitida.");
  const supabase = await createClient();
  const end = new Date();
  const start = new Date(end.getTime() - 30 * 86400000);
  const { error } = await supabase.from("stats_uploads").insert({ creator_id: s.userId, video_path: p.data.path, note: p.data.note || null, period_start: start.toISOString().slice(0, 10), period_end: end.toISOString().slice(0, 10) });
  if (error) return fail(dbErrorMessage(error));
  await log(s.userId, "stats.upload", "creator", s.userId);
  revalidatePath("/app/creador/estadisticas");
  revalidatePath("/app/creador");
  return { ok: true };
}

export async function deleteStatsUpload(id: string): Promise<Result> {
  const s = await requireRole("creator");
  const supabase = await createClient();
  const { data: row } = await supabase.from("stats_uploads").select("id, video_path, status").eq("id", id).eq("creator_id", s.userId).maybeSingle();
  if (!row) return fail("No encontrado.");
  if (row.status !== "pending") return fail("Ya está revisado; no se puede borrar.");
  // Primero el archivo (la política de Storage solo deja borrarlo mientras la fila siga pendiente) y luego la fila.
  const { error: e1 } = await supabase.storage.from("privado").remove([row.video_path]);
  if (e1) reportError("deleteStatsUpload: archivo", e1, { path: row.video_path });
  const { error } = await supabase.from("stats_uploads").delete().eq("id", id).eq("status", "pending");
  if (error) return fail(dbErrorMessage(error));
  revalidatePath("/app/creador/estadisticas");
  return { ok: true };
}

/* ---------- Mi dinero ---------- */
const fiscalSchema = z.object({
  fiscal_name: z.string().trim().min(3, "Nombre o razón social").max(120),
  tax_id: z.string().trim().min(5, "NIF / CIF / pasaporte").max(30),
  address: z.string().trim().min(5, "Dirección completa").max(200),
  city: z.string().trim().min(2).max(80),
  postal_code: z.string().trim().min(3).max(12),
  country: z.string().trim().length(2),
  iban: z
    .string()
    .trim()
    .transform((v) => v.replace(/\s+/g, "").toUpperCase())
    .refine((v) => /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(v), "IBAN no válido"),
  is_company: z.boolean().optional(),
  vat_registered: z.boolean().optional(),
});
export type FiscalInput = z.input<typeof fiscalSchema>;

export async function saveFiscal(input: FiscalInput): Promise<Result> {
  const s = await requireRole("creator");
  const p = fiscalSchema.safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Revisa los datos.");
  const supabase = await createClient();
  const { error } = await supabase.from("creators").update({ fiscal: p.data satisfies Json }).eq("user_id", s.userId);
  if (error) return fail(dbErrorMessage(error));
  await log(s.userId, "creator.fiscal", "creator", s.userId);
  revalidatePath("/app/creador/dinero");
  revalidatePath("/app/creador");
  return { ok: true };
}

/** Pide el cobro de todo el saldo disponible: importe, reserva de movimientos y "un solo cobro abierto", en una transacción. */
export async function requestPayout(): Promise<Result> {
  const s = await requireRole("creator");
  const [panel, com] = await Promise.all([getPanelContent(), getCommissions()]);
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("request_payout", { p_creator: s.userId, p_fee_pct: com.creator_withdraw_pct, p_min_cents: Math.round(panel.payout_min_eur * 100) });
  if (error) return fail(error.code === "23505" ? "Ya tienes un cobro en curso. Espera a que se pague." : dbErrorMessage(error, "No se pudo crear el cobro."));
  const r = data as { payout_id: string; amount_cents: number; fee_cents: number; net_cents: number };
  const admins = adminEmails();
  if (admins.length) await sendEmail(contactNotificationMail(admins, { name: s.profile.full_name ?? s.email, email: s.email, kind: "cobro", message: `Ha solicitado un cobro: ${formatMoney(r.amount_cents)} generados − ${com.creator_withdraw_pct} % gestión (${formatMoney(r.fee_cents)}) = ${formatMoney(r.net_cents)} a pagar. Revisa Admin → Cobros.` }));
  revalidatePath("/app/creador/dinero");
  revalidatePath("/app/creador");
  return { ok: true };
}

/** Adjunta (o sustituye) la factura de un cobro abierto. Un cobro pagado o rechazado no se reabre. */
export async function attachInvoice(input: { payout_id: string; path: string; invoice_number?: string }): Promise<Result> {
  const s = await requireRole("creator");
  const p = z.object({ payout_id: z.string().uuid(), path: z.string().min(5).max(300), invoice_number: z.string().trim().max(60).optional() }).safeParse(input);
  if (!p.success) return fail("Datos no válidos.");
  if (!p.data.path.startsWith(`${s.userId}/facturas/`)) return fail("Ruta no permitida.");
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("attach_payout_invoice", { p_payout: p.data.payout_id, p_creator: s.userId, p_path: p.data.path, p_number: p.data.invoice_number || null });
  if (error) return fail(dbErrorMessage(error));
  // La factura sustituida ya no justifica nada: se borra (la sustitución queda en activity_log).
  const previous = (data as { previous_path: string | null }).previous_path;
  if (previous) {
    const { error: e } = await admin.storage.from("privado").remove([previous]);
    if (e) reportError("attachInvoice: borrar factura anterior", e, { previous });
  }
  revalidatePath("/app/creador/dinero");
  return { ok: true };
}

/* ---------- Mi cuenta ---------- */
export async function saveAccountBasics(input: { display_name: string; avatar_url?: string | null; country?: string }): Promise<Result> {
  const s = await requireRole("creator");
  const p = z.object({ display_name: z.string().trim().min(2).max(80), avatar_url: z.string().url().nullable().optional(), country: z.string().length(2).optional() }).safeParse(input);
  if (!p.success) return fail("Nombre de 2 a 80 letras.");
  const supabase = await createClient();
  const patch: TablesUpdate<"creators"> = { display_name: p.data.display_name };
  if (p.data.avatar_url !== undefined) patch.avatar_url = p.data.avatar_url;
  const { error } = await supabase.from("creators").update(patch).eq("user_id", s.userId);
  if (error) return fail(dbErrorMessage(error));
  checked("saveAccountBasics: perfil", await supabase.from("profiles").update({ full_name: p.data.display_name, ...(p.data.country ? { country: p.data.country.toUpperCase() } : {}) }).eq("id", s.userId));
  revalidatePath("/app/creador", "layout");
  return { ok: true };
}

export async function saveCreatorProfile(input: { niches: string[]; content_language: string; audience_country: string }): Promise<Result> {
  const s = await requireRole("creator");
  const p = z.object({ niches: z.array(z.string()).min(1, "Elige al menos un tipo de contenido").max(3), content_language: z.string().length(2), audience_country: z.string().min(2).max(10) }).safeParse({ ...input, niches: knownNiches(input.niches) });
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Revisa los campos.");
  const supabase = await createClient();
  const { error } = await supabase.from("creators").update({ niches: p.data.niches, content_language: p.data.content_language, audience_country: p.data.audience_country }).eq("user_id", s.userId);
  if (error) return fail(dbErrorMessage(error));
  const { recomputeCreatorPrice } = await import("@/lib/metrics");
  await recomputeCreatorPrice(s.userId);
  revalidatePath("/app/creador", "layout");
  return { ok: true };
}

export async function resubmitProfile(): Promise<Result> {
  const s = await requireRole("creator");
  // review_status solo lo escribe el servidor (la RLS no deja al creador tocarlo).
  const { data: rows, error } = await createAdminClient().from("creators").update({ review_status: "pending" }).eq("user_id", s.userId).eq("review_status", "rejected").select("user_id");
  if (error) return fail(dbErrorMessage(error));
  if (!rows?.length) return fail("Tu perfil no está pendiente de cambios.");
  await log(s.userId, "creator.resubmit", "creator", s.userId);
  revalidatePath("/app/creador", "layout");
  return { ok: true };
}

export async function changeEmail(input: { email: string }): Promise<Result> {
  await requireRole("creator");
  const p = z.object({ email: z.string().trim().email() }).safeParse(input);
  if (!p.success) return fail("Email no válido.");
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ email: p.data.email });
  if (error) return fail(error.message);
  return { ok: true };
}

/**
 * Baja de la cuenta. Pide la contraseña (si la tiene) y, si queda saldo, confirmación explícita de que se pierde.
 * Con historial de pagos la cuenta se anonimiza y se conservan los registros económicos (ver account-deletion).
 */
export async function deleteMyAccount(input: { confirm: string; password?: string; accept_balance_loss?: boolean }): Promise<Result> {
  const s = await requireRole("creator");
  if (input.confirm.trim().toUpperCase() !== "BORRAR") return fail("Escribe BORRAR para confirmar.");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return fail("Sesión caducada.");
  if (user.user_metadata?.has_password === true) {
    if (!input.password) return fail("Escribe tu contraseña para confirmar.");
    // Verificamos la contraseña con un cliente aparte para no tocar la sesión.
    const { createClient: createBare } = await import("@supabase/supabase-js");
    const env = supabasePublicEnv();
    const bare = createBare(env.url, env.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error: pwError } = await bare.auth.signInWithPassword({ email: user.email!, password: input.password });
    if (pwError) return fail("La contraseña no es correcta.");
  }
  const { data: summary } = await createAdminClient().rpc("creator_money_summary", { p_creator: s.userId });
  const available = (summary as { available_cents?: number } | null)?.available_cents ?? 0;
  if (available > 0 && !input.accept_balance_loss) return fail(`Tienes ${formatMoney(available)} disponibles. Pide el cobro antes o confirma que renuncias a ese saldo.`);
  const { removeCreatorAccount } = await import("@/lib/account-deletion");
  const r = await removeCreatorAccount(s.userId, s.userId, available > 0 ? `Baja con ${formatMoney(available)} sin cobrar (aceptado)` : "Baja solicitada por el creador");
  if (!r.ok) return fail(r.error ?? "No se pudo dar de baja la cuenta.");
  await supabase.auth.signOut();
  return { ok: true };
}

/* ---------- Cuentas vinculadas ---------- */
const platformSchema = z.enum(["tiktok", "instagram", "youtube"]);
const makeCode = () => "VZ-" + Math.random().toString(36).slice(2, 7).toUpperCase();

export async function startLink(input: { platform: Platform; handle: string }): Promise<Result<{ code: string }>> {
  const s = await requireRole("creator");
  const p = z.object({ platform: platformSchema, handle: z.string().trim().min(2).max(120) }).safeParse(input);
  if (!p.success) return fail("Indica tu usuario.");
  let handle: string;
  try {
    handle = normalizeHandle(p.data.platform, p.data.handle);
  } catch {
    return fail("Ese usuario no parece válido.");
  }
  const admin = createAdminClient();
  const { data: taken } = await admin.from("creator_accounts").select("creator_id").eq("platform", p.data.platform).eq("handle", handle).neq("creator_id", s.userId).eq("link_status", "linked").maybeSingle();
  if (taken) return fail("Esa cuenta ya está vinculada a otro creador. Si es tuya, escríbenos.");
  const { data: existing } = await admin.from("creator_accounts").select("id, link_code, link_status, handle").eq("creator_id", s.userId).eq("platform", p.data.platform).maybeSingle();
  if (existing?.link_status === "linked" && existing.handle === handle) return fail("Esa cuenta ya está vinculada.");
  const code = existing?.link_code && existing.handle === handle && existing.link_status !== "linked" ? existing.link_code : makeCode();
  // Escritura con la service role (la RLS no deja al creador escribir cuentas): la vinculación queda pendiente;
  // si cambia el usuario se reinician también la verificación y las cifras medidas de la cuenta anterior.
  const patch: TablesInsert<"creator_accounts"> = { creator_id: s.userId, platform: p.data.platform, handle, url: profileUrl(p.data.platform, handle), link_code: code, link_status: "pending", link_requested_at: new Date().toISOString(), linked_at: null };
  if (existing && existing.handle !== handle) Object.assign(patch, { verified: false, followers: null, median_views_30d: null, mean_views_30d: null, videos_30d: null, measured_at: null, raw: null });
  const { error } = await admin.from("creator_accounts").upsert(patch, { onConflict: "creator_id,platform" });
  if (error) return fail(dbErrorMessage(error));
  revalidatePath("/app/creador/cuentas-vinculadas");
  return { ok: true, data: { code } };
}

export async function verifyLink(input: { platform: Platform }): Promise<Result<{ linked: boolean; message: string }>> {
  const s = await requireRole("creator");
  const p = z.object({ platform: platformSchema }).safeParse(input);
  if (!p.success) return fail("Red no válida.");
  const supabase = await createClient();
  const { data: acc } = await supabase.from("creator_accounts").select("*").eq("creator_id", s.userId).eq("platform", p.data.platform).maybeSingle();
  if (!acc || !acc.link_code) return fail("Primero añade tu usuario.");
  if (acc.link_status === "linked") return { ok: true, data: { linked: true, message: "Ya está vinculada." } };

  if (p.data.platform === "tiktok" && process.env.APIFY_TOKEN) {
    const bio = await fetchTikTokBio(acc.handle);
    if (bio != null) {
      if (bio.toUpperCase().includes(acc.link_code.toUpperCase())) {
        // Solo el servidor marca la cuenta como vinculada, después de leer la bio.
        const { error } = await createAdminClient().from("creator_accounts").update({ link_status: "linked", linked_at: new Date().toISOString() }).eq("id", acc.id).eq("creator_id", s.userId);
        if (error) return fail(error.code === "23505" ? "Esa cuenta ya está vinculada a otro creador. Si es tuya, escríbenos." : dbErrorMessage(error));
        await log(s.userId, "account.linked", "creator_account", acc.id, { platform: acc.platform, handle: acc.handle, auto: true });
        revalidatePath("/app/creador/cuentas-vinculadas");
        revalidatePath("/app/creador");
        return { ok: true, data: { linked: true, message: "¡Vinculada! Ya puedes quitar el código de tu bio." } };
      }
      return { ok: true, data: { linked: false, message: "Todavía no vemos el código en tu bio. Guarda los cambios en TikTok, espera un minuto y vuelve a pulsar." } };
    }
  }
  // Sin lectura automática: queda pendiente para que lo compruebe el equipo.
  await log(s.userId, "account.link_requested", "creator_account", acc.id, { platform: acc.platform, handle: acc.handle });
  const admins = adminEmails();
  if (admins.length) await sendEmail(contactNotificationMail(admins, { name: s.profile.full_name ?? s.email, email: s.email, kind: "vinculación", message: `Pide verificar ${acc.platform} @${acc.handle} con el código ${acc.link_code}. Revisa Admin → Creadores.` }));
  return { ok: true, data: { linked: false, message: "Hemos avisado al equipo: comprobamos el código en tu bio y te confirmamos por email en menos de 24 h." } };
}

export async function unlinkAccount(input: { platform: Platform }): Promise<Result> {
  const s = await requireRole("creator");
  const p = z.object({ platform: platformSchema }).safeParse(input);
  if (!p.success) return fail("Red no válida.");
  const { error } = await createAdminClient().from("creator_accounts").delete().eq("creator_id", s.userId).eq("platform", p.data.platform);
  if (error) return fail(dbErrorMessage(error));
  const { recomputeCreatorPrice } = await import("@/lib/metrics");
  await recomputeCreatorPrice(s.userId);
  revalidatePath("/app/creador/cuentas-vinculadas");
  revalidatePath("/app/creador");
  return { ok: true };
}

/* ---------- Ayuda ---------- */
export async function sendHelpMessage(input: { subject: string; message: string }): Promise<Result> {
  const s = await requireRole("creator");
  const p = z.object({ subject: z.string().trim().min(3).max(120), message: z.string().trim().min(10, "Cuéntanos un poco más").max(3000) }).safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Revisa el mensaje.");
  const admin = createAdminClient();
  const name = s.profile.full_name ?? s.email;
  const { error } = await admin.from("contact_messages").insert({ name, email: s.email, kind: `panel: ${p.data.subject}`, message: p.data.message });
  if (error) return fail(dbErrorMessage(error));
  const admins = adminEmails();
  if (admins.length) await sendEmail(contactNotificationMail(admins, { name, email: s.email, kind: p.data.subject, message: p.data.message }));
  return { ok: true };
}

/* ---------- Campañas: propuesta de precio ---------- */
export async function applyToCampaign(input: { campaign_id: string; price_eur: number; message?: string }): Promise<Result> {
  const s = await requireRole("creator");
  const p = z.object({ campaign_id: z.string().uuid(), price_eur: z.number().min(1).max(100000), message: z.string().trim().max(500).optional() }).safeParse(input);
  if (!p.success) return fail("Indica tu precio por vídeo en euros.");
  const cents = Math.round(p.data.price_eur * 100);
  const admin = createAdminClient();
  // Perfil aprobado, campaña abierta y estado de la propuesta se comprueban y escriben en una transacción.
  const { error } = await admin.rpc("apply_to_campaign", { p_creator: s.userId, p_campaign: p.data.campaign_id, p_cents: cents, p_message: p.data.message || null });
  if (error) return fail(dbErrorMessage(error));
  try {
    const { data: c } = await admin.from("campaigns").select("id, name, org_id").eq("id", p.data.campaign_id).single();
    const { notifyOrg } = await import("@/lib/campaign-flow");
    if (c) await notifyOrg(c.org_id, `Nueva propuesta en ${c.name}`, `${s.profile.full_name ?? "un creador"} propone ${formatMoney(cents)} por vídeo en «${c.name}». Acéptala, haz una contraoferta o recházala desde tu panel.`, `${siteUrl()}/app/artista/campanas/${c.id}`);
  } catch (e) {
    reportError("applyToCampaign: aviso no enviado", e);
  }
  revalidatePath("/app/creador/campanas");
  revalidatePath(`/app/creador/campanas/${p.data.campaign_id}`);
  return { ok: true };
}

/** El creador acepta la contraoferta del artista (precio = contraoferta y max_creators, en la base de datos). */
export async function acceptCounter(input: { campaign_id: string }): Promise<Result> {
  const s = await requireRole("creator");
  const p = z.object({ campaign_id: z.string().uuid() }).safeParse(input);
  if (!p.success) return fail("Datos no válidos.");
  const supabase = await createClient();
  const { data: app } = await supabase.from("campaign_applications").select("id").eq("campaign_id", p.data.campaign_id).eq("creator_id", s.userId).maybeSingle();
  if (!app) return fail("No hay contraoferta que aceptar.");
  const { error } = await createAdminClient().rpc("accept_application", { p_app: app.id, p_actor: s.userId, p_by: "creator" });
  if (error) return fail(dbErrorMessage(error));
  revalidatePath("/app/creador/campanas");
  revalidatePath("/app/artista", "layout");
  return { ok: true };
}

/** Retira la propuesta o deja la campaña (si ya estaba dentro, avisa al equipo). */
export async function withdrawApplication(input: { campaign_id: string; reason?: string }): Promise<Result> {
  const s = await requireRole("creator");
  const p = z.object({ campaign_id: z.string().uuid(), reason: z.string().trim().max(500).optional() }).safeParse(input);
  if (!p.success) return fail("Datos no válidos.");
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("withdraw_application", { p_creator: s.userId, p_campaign: p.data.campaign_id, p_reason: p.data.reason || null });
  if (error) return fail(dbErrorMessage(error));
  if ((data as { was_in: boolean }).was_in) {
    const { data: c } = await admin.from("campaigns").select("name, org_id").eq("id", p.data.campaign_id).maybeSingle();
    if (c) {
      const { notifyOrg } = await import("@/lib/campaign-flow");
      await notifyOrg(c.org_id, `${s.profile.full_name ?? "Un creador"} ha dejado ${c.name}`, `${s.profile.full_name ?? "un creador"} ha dejado la campaña «${c.name}»${p.data.reason ? `: ${p.data.reason}` : ""}. Sus vídeos ya aprobados se mantienen.`, `${siteUrl()}/app/artista/campanas/${p.data.campaign_id}`);
      const admins = adminEmails();
      if (admins.length) await sendEmail(contactNotificationMail(admins, { name: s.profile.full_name ?? s.email, email: s.email, kind: "deja campaña", message: `Ha dejado «${c.name}»${p.data.reason ? `: ${p.data.reason}` : ""}.` }));
    }
  }
  revalidatePath("/app/creador", "layout");
  revalidatePath("/app/artista", "layout");
  return { ok: true };
}

/* ---------- Mis vídeos ---------- */
export async function submitVideo(input: { campaign_id: string; video_url?: string; file_path?: string; caption?: string; resubmit_of?: string }): Promise<Result> {
  const s = await requireRole("creator");
  const p = z
    .object({ campaign_id: z.string().uuid(), video_url: z.string().trim().url().max(400).or(z.literal("")).optional(), file_path: z.string().max(300).optional(), caption: z.string().trim().max(500).optional(), resubmit_of: z.string().uuid().optional() })
    .safeParse(input);
  if (!p.success) return fail("Pega el enlace del vídeo (https://www.tiktok.com/…).");
  if (!p.data.video_url && !p.data.file_path) return fail("Pega el enlace del vídeo o sube el archivo.");
  if (p.data.file_path && !p.data.file_path.startsWith(`${s.userId}/videos/`)) return fail("Ruta no permitida.");
  const admin = createAdminClient();
  // Propuesta aceptada, campaña en marcha, máximo de vídeos y precio de la propuesta: lo comprueba la función.
  const { error } = await admin.rpc("submit_video", { p_creator: s.userId, p_campaign: p.data.campaign_id, p_video_url: p.data.video_url || null, p_file_path: p.data.file_path || null, p_caption: p.data.caption || null, p_resubmit_of: p.data.resubmit_of ?? null });
  if (error) return fail(dbErrorMessage(error));
  const { data: c } = await admin.from("campaigns").select("id, name, org_id").eq("id", p.data.campaign_id).maybeSingle();
  if (c) {
    const { notifyOrg } = await import("@/lib/campaign-flow");
    await notifyOrg(c.org_id, `Nuevo vídeo en ${c.name}`, `${s.profile.full_name ?? "un creador"} ha subido un vídeo a «${c.name}». Revísalo y apruébalo desde tu panel.`, `${siteUrl()}/app/artista/campanas/${c.id}`);
  }
  revalidatePath("/app/creador/videos");
  revalidatePath("/app/artista", "layout");
  return { ok: true };
}
