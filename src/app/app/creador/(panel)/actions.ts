"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { clearSessionCookies, reauthenticate } from "@/lib/reauth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCommissions, getPanelContent } from "@/lib/config";
import { withdrawFee } from "@/lib/economics";
import { adminEmails, contactNotificationMail, sendEmail } from "@/lib/email";
import { fetchTikTokBio, normalizeHandle, profileUrl } from "@/lib/scraping/apify";
import { knownNiches } from "@/lib/niches";
import type { Creator, Json, Platform } from "@/lib/database.types";

export interface Result<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}

const fail = <T = undefined,>(error: string): Result<T> => ({ ok: false, error });

async function log(actorId: string, action: string, objectType: string, objectId: string, details?: Record<string, unknown>) {
  const admin = createAdminClient();
  await admin.from("activity_log").insert({ actor_id: actorId, action, object_type: objectType, object_id: objectId, details: (details ?? null) as Json });
}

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
  if (error) return fail(error.message);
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
  if (row.status === "reviewed") return fail("Ya está revisado; no se puede borrar.");
  await supabase.storage.from("privado").remove([row.video_path]);
  const { error } = await supabase.from("stats_uploads").delete().eq("id", id);
  if (error) return fail(error.message);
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
  const { error } = await supabase.from("creators").update({ fiscal: p.data as Json }).eq("user_id", s.userId);
  if (error) return fail(error.message);
  await log(s.userId, "creator.fiscal", "creator", s.userId);
  revalidatePath("/app/creador/dinero");
  revalidatePath("/app/creador");
  return { ok: true };
}

export async function requestPayout(): Promise<Result> {
  const s = await requireRole("creator");
  const [panel, com, supabase] = await Promise.all([getPanelContent(), getCommissions(), createClient()]);
  const { data: creator } = await supabase.from("creators").select("fiscal, review_status").eq("user_id", s.userId).single();
  const fiscal = (creator?.fiscal ?? null) as { tax_id?: string } | null;
  if (!fiscal?.tax_id) return fail("Antes rellena tus datos de cobro.");
  const { data: open } = await supabase.from("payouts").select("id").eq("creator_id", s.userId).in("status", ["requested", "invoice_received"]).limit(1);
  if (open?.length) return fail("Ya tienes un cobro en curso. Espera a que se pague.");
  const { data: avail } = await supabase.from("earnings").select("id, amount_cents").eq("creator_id", s.userId).eq("status", "available").is("payout_id", null);
  const total = (avail ?? []).reduce((a, e) => a + e.amount_cents, 0);
  if (total < panel.payout_min_eur * 100) return fail(`El mínimo para pedir un cobro es ${panel.payout_min_eur} €.`);
  const fee = withdrawFee(total, com.creator_withdraw_pct);
  const { data: payout, error } = await supabase.from("payouts").insert({ creator_id: s.userId, amount_cents: total, fee_pct: com.creator_withdraw_pct, fee_cents: fee.fee_cents, net_cents: fee.net_cents }).select("id").single();
  if (error || !payout) return fail(error?.message ?? "No se pudo crear el cobro.");
  // Los movimientos quedan reservados para este cobro (con la clave de servicio: la RLS solo deja leer al creador).
  const admin = createAdminClient();
  await admin.from("earnings").update({ payout_id: payout.id }).in("id", (avail ?? []).map((e) => e.id));
  await log(s.userId, "payout.requested", "payout", payout.id, { amount_cents: total, fee_cents: fee.fee_cents, net_cents: fee.net_cents });
  const admins = adminEmails();
  if (admins.length) await sendEmail(contactNotificationMail(admins, { name: s.profile.full_name ?? s.email, email: s.email, kind: "cobro", message: `Ha solicitado un cobro: ${(total / 100).toFixed(2)} € generados − ${com.creator_withdraw_pct} % gestión = ${(fee.net_cents / 100).toFixed(2)} € a pagar. Revisa Admin → Cobros.` }));
  revalidatePath("/app/creador/dinero");
  return { ok: true };
}

export async function attachInvoice(input: { payout_id: string; path: string; invoice_number?: string }): Promise<Result> {
  const s = await requireRole("creator");
  const p = z.object({ payout_id: z.string().uuid(), path: z.string().min(5).max(300), invoice_number: z.string().trim().max(60).optional() }).safeParse(input);
  if (!p.success) return fail("Datos no válidos.");
  if (!p.data.path.startsWith(`${s.userId}/facturas/`)) return fail("Ruta no permitida.");
  const admin = createAdminClient();
  const { data: payout } = await admin.from("payouts").select("id, creator_id, status").eq("id", p.data.payout_id).maybeSingle();
  if (!payout || payout.creator_id !== s.userId) return fail("Cobro no encontrado.");
  if (payout.status === "paid") return fail("Este cobro ya está pagado.");
  const { error } = await admin.from("payouts").update({ invoice_path: p.data.path, invoice_number: p.data.invoice_number || null, status: "invoice_received" }).eq("id", payout.id);
  if (error) return fail(error.message);
  await log(s.userId, "payout.invoice", "payout", payout.id);
  revalidatePath("/app/creador/dinero");
  return { ok: true };
}

/* ---------- Mi cuenta ---------- */
export async function saveAccountBasics(input: { display_name: string; avatar_url?: string | null; country?: string }): Promise<Result> {
  const s = await requireRole("creator");
  const p = z.object({ display_name: z.string().trim().min(2).max(80), avatar_url: z.string().url().nullable().optional(), country: z.string().length(2).optional() }).safeParse(input);
  if (!p.success) return fail("Nombre de 2 a 80 letras.");
  const supabase = await createClient();
  const patch: Partial<Creator> = { display_name: p.data.display_name };
  if (p.data.avatar_url !== undefined) patch.avatar_url = p.data.avatar_url;
  const { error } = await supabase.from("creators").update(patch).eq("user_id", s.userId);
  if (error) return fail(error.message);
  await supabase.from("profiles").update({ full_name: p.data.display_name, ...(p.data.country ? { country: p.data.country.toUpperCase() } : {}) }).eq("id", s.userId);
  revalidatePath("/app/creador", "layout");
  return { ok: true };
}

export async function saveCreatorProfile(input: { niches: string[]; content_language: string; audience_country: string }): Promise<Result> {
  const s = await requireRole("creator");
  const p = z.object({ niches: z.array(z.string()).min(1, "Elige al menos un tipo de contenido").max(3), content_language: z.string().length(2), audience_country: z.string().min(2).max(10) }).safeParse({ ...input, niches: knownNiches(input.niches) });
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Revisa los campos.");
  const supabase = await createClient();
  const { error } = await supabase.from("creators").update({ niches: p.data.niches, content_language: p.data.content_language, audience_country: p.data.audience_country }).eq("user_id", s.userId);
  if (error) return fail(error.message);
  const { recomputeCreatorPrice } = await import("@/lib/metrics");
  await recomputeCreatorPrice(s.userId);
  revalidatePath("/app/creador", "layout");
  return { ok: true };
}

export async function resubmitProfile(): Promise<Result> {
  const s = await requireRole("creator");
  const supabase = await createClient();
  const { error } = await supabase.from("creators").update({ review_status: "pending" }).eq("user_id", s.userId).eq("review_status", "rejected");
  if (error) return fail(error.message);
  await log(s.userId, "creator.resubmit", "creator", s.userId);
  revalidatePath("/app/creador", "layout");
  return { ok: true };
}

/* El cambio de email está en @/lib/password-actions (requestEmailChange): reautenticación y doble confirmación. */

export async function deleteMyAccount(input: { confirm: string; password?: string }): Promise<Result> {
  const s = await requireRole("creator");
  if (String(input.confirm ?? "").trim().toUpperCase() !== "BORRAR") return fail("Escribe BORRAR para confirmar.");
  // Reautenticación: contraseña actual (o haber entrado hace poco si la cuenta no tiene).
  const reauthError = await reauthenticate(s, typeof input.password === "string" ? input.password.slice(0, 200) : undefined);
  if (reauthError) return fail(reauthError);
  const admin = createAdminClient();
  const { data: open } = await admin.from("payouts").select("id").eq("creator_id", s.userId).in("status", ["requested", "invoice_received"]).limit(1);
  if (open?.length) return fail("Tienes un cobro en curso. Escríbenos y lo cerramos antes de borrar la cuenta.");
  await log(s.userId, "creator.self_delete", "creator", s.userId, { email: s.email });
  const { error } = await admin.auth.admin.deleteUser(s.userId);
  if (error) return fail("No se ha podido borrar la cuenta. Escríbenos a hola@viralizamos.es.");
  // Sin cookies de sesión de una cuenta que ya no existe.
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  await clearSessionCookies();
  return { ok: true };
}

/* ---------- Cuentas vinculadas ---------- */
const platformSchema = z.enum(["tiktok", "instagram", "youtube", "facebook"]);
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
  const supabase = await createClient();
  const { data: existing } = await supabase.from("creator_accounts").select("id, link_code, link_status, handle").eq("creator_id", s.userId).eq("platform", p.data.platform).maybeSingle();
  const code = existing?.link_code && existing.handle === handle && existing.link_status !== "linked" ? existing.link_code : makeCode();
  const patch = { creator_id: s.userId, platform: p.data.platform, handle, url: profileUrl(p.data.platform, handle), link_code: code, link_status: "pending" as const, link_requested_at: new Date().toISOString(), linked_at: null };
  const { error } = await supabase.from("creator_accounts").upsert(patch, { onConflict: "creator_id,platform" });
  if (error) return fail(error.message);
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
        await supabase.from("creator_accounts").update({ link_status: "linked", linked_at: new Date().toISOString() }).eq("id", acc.id);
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
  const supabase = await createClient();
  const { error } = await supabase.from("creator_accounts").delete().eq("creator_id", s.userId).eq("platform", p.data.platform);
  if (error) return fail(error.message);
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
  if (error) return fail(error.message);
  const admins = adminEmails();
  if (admins.length) await sendEmail(contactNotificationMail(admins, { name, email: s.email, kind: p.data.subject, message: p.data.message }));
  return { ok: true };
}

/* ---------- Campañas: propuesta de precio ---------- */
export async function applyToCampaign(input: { campaign_id: string; price_eur: number; message?: string }): Promise<Result> {
  const s = await requireRole("creator");
  const p = z.object({ campaign_id: z.string().uuid(), price_eur: z.number().min(1).max(100000), message: z.string().trim().max(500).optional() }).safeParse(input);
  if (!p.success) return fail("Indica tu precio por vídeo en euros.");
  const supabase = await createClient();
  const [{ data: me }, { data: c }, { data: existing }] = await Promise.all([
    supabase.from("creators").select("review_status").eq("user_id", s.userId).single(),
    supabase.from("campaigns").select("id, status, name, org_id").eq("id", p.data.campaign_id).maybeSingle(),
    supabase.from("campaign_applications").select("id, status").eq("campaign_id", p.data.campaign_id).eq("creator_id", s.userId).maybeSingle(),
  ]);
  if (me?.review_status !== "approved") return fail("Tu perfil tiene que estar aprobado para proponer.");
  if (!c || (c.status !== "approved" && c.status !== "active")) return fail("Esta campaña no admite creadores ahora mismo.");
  if (existing?.status === "accepted") return fail("Ya estás dentro de esta campaña.");
  if (existing?.status === "rejected") return fail("Esta campaña ya rechazó tu propuesta.");
  if (existing?.status === "removed") return fail("Te dieron de baja de esta campaña; no puedes volver a proponer.");
  const cents = Math.round(p.data.price_eur * 100);
  const { error } = await supabase
    .from("campaign_applications")
    .upsert({ campaign_id: c.id, creator_id: s.userId, status: "requested", proposed_cents: cents, counter_cents: null, agreed_cents: null, message: p.data.message || null, decided_at: null }, { onConflict: "campaign_id,creator_id" });
  if (error) return fail(error.message);
  try {
    await log(s.userId, "application.proposed", "campaign", c.id, { cents });
    const site = process.env.NEXT_PUBLIC_SITE_URL || "https://viralizamos.vercel.app";
    const { notifyOrg } = await import("@/lib/campaign-flow");
    await notifyOrg(c.org_id, `Nueva propuesta en ${c.name}`, `${s.profile.full_name ?? "un creador"} propone ${(cents / 100).toFixed(0)} € por vídeo en «${c.name}». Acéptala, haz una contraoferta o recházala desde tu panel.`, `${site}/app/artista/campanas/${c.id}`);
  } catch (e) {
    console.error("[applyToCampaign] aviso no enviado", e);
  }
  revalidatePath("/app/creador/campanas");
  revalidatePath(`/app/creador/campanas/${c.id}`);
  return { ok: true };
}

/** El creador acepta la contraoferta del artista. */
export async function acceptCounter(input: { campaign_id: string }): Promise<Result> {
  const s = await requireRole("creator");
  const p = z.object({ campaign_id: z.string().uuid() }).safeParse(input);
  if (!p.success) return fail("Datos no válidos.");
  const supabase = await createClient();
  const { data: app } = await supabase.from("campaign_applications").select("*").eq("campaign_id", p.data.campaign_id).eq("creator_id", s.userId).maybeSingle();
  if (!app || app.status !== "countered" || !app.counter_cents) return fail("No hay contraoferta que aceptar.");
  const { error } = await supabase.from("campaign_applications").update({ status: "accepted", agreed_cents: app.counter_cents, decided_at: new Date().toISOString() }).eq("id", app.id);
  if (error) return fail(error.message);
  const admin = createAdminClient();
  await admin.from("campaigns").update({ status: "active" }).eq("id", p.data.campaign_id).eq("status", "approved");
  await log(s.userId, "application.counter_accepted", "campaign", p.data.campaign_id, { cents: app.counter_cents });
  revalidatePath("/app/creador/campanas");
  revalidatePath("/app/artista", "layout");
  return { ok: true };
}

/** Retira la propuesta o deja la campaña (si ya estaba dentro, avisa al equipo). */
export async function withdrawApplication(input: { campaign_id: string; reason?: string }): Promise<Result> {
  const s = await requireRole("creator");
  const p = z.object({ campaign_id: z.string().uuid(), reason: z.string().trim().max(500).optional() }).safeParse(input);
  if (!p.success) return fail("Datos no válidos.");
  const supabase = await createClient();
  const { data: app } = await supabase.from("campaign_applications").select("id, status").eq("campaign_id", p.data.campaign_id).eq("creator_id", s.userId).maybeSingle();
  if (!app || !["requested", "countered", "accepted"].includes(app.status)) return fail("No estás en esta campaña.");
  const wasIn = app.status === "accepted";
  const { error } = await supabase.from("campaign_applications").update({ status: "withdrawn", counter_note: p.data.reason || null, decided_at: new Date().toISOString() }).eq("id", app.id);
  if (error) return fail(error.message);
  if (wasIn) {
    const admin = createAdminClient();
    await admin.from("campaign_videos").update({ status: "rejected", org_comment: "El creador dejó la campaña", updated_at: new Date().toISOString() }).eq("application_id", app.id).in("status", ["submitted", "changes_requested"]);
    const { data: c } = await admin.from("campaigns").select("name, org_id").eq("id", p.data.campaign_id).maybeSingle();
    await log(s.userId, "application.left", "campaign", p.data.campaign_id, { reason: p.data.reason });
    if (c) {
      const site = process.env.NEXT_PUBLIC_SITE_URL || "https://viralizamos.vercel.app";
      const { notifyOrg } = await import("@/lib/campaign-flow");
      await notifyOrg(c.org_id, `${s.profile.full_name ?? "Un creador"} ha dejado ${c.name}`, `${s.profile.full_name ?? "un creador"} ha dejado la campaña «${c.name}»${p.data.reason ? `: ${p.data.reason}` : ""}. Sus vídeos ya aprobados se mantienen.`, `${site}/app/artista/campanas/${p.data.campaign_id}`);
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
  const supabase = await createClient();
  const { data: app } = await supabase.from("campaign_applications").select("id, status, agreed_cents").eq("campaign_id", p.data.campaign_id).eq("creator_id", s.userId).maybeSingle();
  if (!app || app.status !== "accepted") return fail("Solo puedes subir vídeos a campañas en las que estás dentro.");
  const { data: c } = await supabase.from("campaigns").select("id, name, org_id, status, creator_pct, platform_pct").eq("id", p.data.campaign_id).maybeSingle();
  if (!c || (c.status !== "active" && c.status !== "approved")) return fail("La campaña no está en marcha.");
  if (p.data.resubmit_of) {
    await supabase.from("campaign_videos").update({ status: "rejected", org_comment: "Sustituido por una nueva versión", updated_at: new Date().toISOString() }).eq("id", p.data.resubmit_of).eq("creator_id", s.userId).eq("status", "changes_requested");
  }
  const { error } = await supabase.from("campaign_videos").insert({ campaign_id: c.id, creator_id: s.userId, application_id: app.id, video_url: p.data.video_url || null, file_path: p.data.file_path || null, caption: p.data.caption || null, price_cents: app.agreed_cents, creator_pct: c.creator_pct, platform_pct: c.platform_pct });
  if (error) return fail(error.message);
  await log(s.userId, "video.submitted", "campaign", c.id);
  const site = process.env.NEXT_PUBLIC_SITE_URL || "https://viralizamos.vercel.app";
  const { notifyOrg } = await import("@/lib/campaign-flow");
  await notifyOrg(c.org_id, `Nuevo vídeo en ${c.name}`, `${s.profile.full_name ?? "un creador"} ha subido un vídeo a «${c.name}». Revísalo y apruébalo desde tu panel.`, `${site}/app/artista/campanas/${c.id}`);
  revalidatePath("/app/creador/videos");
  revalidatePath("/app/artista", "layout");
  return { ok: true };
}
