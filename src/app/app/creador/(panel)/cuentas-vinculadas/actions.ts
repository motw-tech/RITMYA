"use server";
import { randomInt } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminRecipients, contactNotificationMail, sendEmail } from "@/lib/email";
import { logActivity, reportError } from "@/lib/db";
import { fetchBio, normalizeHandle, profileUrl, scrapingEnabled } from "@/lib/scraping/apify";
import { expandShortVideoUrl } from "@/lib/scraping/short-links";
import { platformLabel, platformSchema } from "@/lib/platforms";
import { measureAndStoreAccount, recomputeCreatorPrice, scrapeErrorMessage, scrapeFailedOnOurSide } from "@/lib/metrics";
import type { TablesInsert } from "@/lib/database.types";
import { allowed, countMeasure, creatorCannot, measureRoom, notifyLater, toUserError } from "@/lib/creator/server";
import { fail, ok, type ActionResult } from "@/lib/creator/result";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { manualReadBase, nextStatsRefresh, statsEveryText } from "@/lib/creator-stats";
import { formatDateEs } from "@/lib/dates";

/*
 * Vinculación de cuentas con un código en la bio (#290): TikTok, Instagram y YouTube. La lectura automática de la
 * bio va por Chartex (TikTok) o Apify (Instagram y YouTube); si no se puede, lo revisa el equipo. Solo el servidor marca una cuenta como vinculada.
 */

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const makeCode = () => "RY-" + Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
const TAKEN = "Esa cuenta ya está vinculada a otro creador. Si es tuya, escríbenos desde Ayuda.";

const refresh = () => {
  revalidatePath("/app/creador/cuentas-vinculadas");
  revalidatePath("/app/creador", "layout");
};

/**
 * Conecta o actualiza la cuenta (reunión del 09/11/2026): sin código en la bio. Chartex (TikTok) o Apify leen el perfil y la cuenta queda
 * vinculada con sus cifras. Cambiar de usuario no se puede mientras la cuenta esté en uso en una campaña (#328).
 */
export async function connectAccount(input: { platform: string; handle: string }): Promise<ActionResult<{ message: string }>> {
  const s = await requireRole("creator");
  const p = z.object({ platform: platformSchema, handle: z.string().trim().min(1, "Escribe tu usuario.").max(200) }).safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Escribe tu usuario.");
  const blocked = await creatorCannot(s.userId, "link");
  if (blocked) return fail(blocked);
  if (!scrapingEnabled(p.data.platform)) return fail("Ahora mismo no podemos leer perfiles. Inténtalo más tarde o escríbenos desde Ayuda.");
  let handle: string;
  try {
    // El enlace corto de «Compartir perfil» de TikTok se abre aquí (lleva a tiktok.com/@usuario).
    handle = normalizeHandle(p.data.platform, await expandShortVideoUrl(p.data.handle));
  } catch (e) {
    return fail(scrapeErrorMessage(e));
  }
  const admin = createAdminClient();
  const { data: existing } = await admin.from("creator_accounts").select("handle, link_status, measured_at, manual_read_at").eq("creator_id", s.userId).eq("platform", p.data.platform).maybeSingle();
  if (existing && existing.link_status !== "unlinked" && existing.handle.toLowerCase() !== handle.toLowerCase()) {
    const busy = await accountInUse(s.userId, p.data.platform);
    if (busy) return fail(busy);
  }
  // Lectura a mano una vez cada stats_refresh_days días (C4 de la auditoría de Joan): las cifras se vuelven a leer solas
  // con esa frecuencia (tarea «cifras»). Cuenta cualquier lectura a mano de esta red, sea el @ que sea, aunque se haya
  // desvinculado entretanto (revisión final: si no, se saltaba desvinculando o cambiando A→B→A).
  const days = (await getCampaignFlow()).stats_refresh_days;
  const next = nextStatsRefresh(manualReadBase(existing, !!existing && existing.handle.toLowerCase() === handle.toLowerCase()), days);
  if (next) return fail(`Tus cifras se actualizan solas ${statsEveryText(days)}. Podrás volver a leerlas a mano a partir del ${formatDateEs(next)}.`);
  if (!(await measureRoom(s.userId))) return fail("Has leído muchos perfiles hoy. Vuelve a intentarlo mañana.");
  try {
    const { account, summary } = await measureAndStoreAccount(s.userId, p.data.platform, handle);
    await countMeasure(s.userId);
    const { error: readError } = await admin.from("creator_accounts").update({ manual_read_at: new Date().toISOString() }).eq("id", account.id);
    if (readError) reportError("connectAccount: lectura a mano", readError, { account: account.id });
    await logActivity(s.userId, account.link_status === "linked" ? "account.linked" : "account.review_requested", "creator_account", account.id, { platform: p.data.platform, handle: account.handle, auto: true });
    refresh();
    if (account.link_status === "pending") return ok({ message: `@${account.handle} guardada. Como ya tienes el perfil aprobado, la revisamos antes de que cuente para tu precio: te avisamos por email.` });
    return ok({ message: summary.verified ? `Listo: @${account.handle} conectada con sus cifras de los últimos 30 días.` : `@${account.handle} conectada. Tiene pocos vídeos públicos: lo revisamos al aprobar tu perfil.` });
  } catch (e) {
    if (!scrapeFailedOnOurSide(e)) await countMeasure(s.userId);
    return fail(scrapeErrorMessage(e));
  }
}

/**
 * Empieza (o reintenta) la vinculación: genera el código para la bio. No toca una cuenta ya vinculada (#110): para
 * cambiar de usuario hay que desvincularla antes. Si cambia el usuario, el nuevo no hereda las cifras del anterior.
 */
export async function startLink(input: { platform: string; handle: string }): Promise<ActionResult<{ code: string }>> {
  const s = await requireRole("creator");
  const p = z.object({ platform: platformSchema, handle: z.string().trim().min(1, "Escribe tu usuario.").max(200) }).safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Escribe tu usuario.", "handle");
  const blocked = await creatorCannot(s.userId, "link");
  if (blocked) return fail(blocked);
  let handle: string;
  try {
    // El enlace corto de «Compartir perfil» de TikTok se abre aquí (lleva a tiktok.com/@usuario).
    handle = normalizeHandle(p.data.platform, await expandShortVideoUrl(p.data.handle));
  } catch (e) {
    return fail(scrapeErrorMessage(e), "handle");
  }
  const admin = createAdminClient();
  const { data: taken } = await admin.from("creator_accounts").select("id").eq("platform", p.data.platform).ilike("handle", handle.replace(/[\\%_]/g, (m) => `\\${m}`)).eq("link_status", "linked").neq("creator_id", s.userId).limit(1);
  if (taken?.length) return fail(TAKEN, "handle");
  const { data: existing } = await admin.from("creator_accounts").select("id, link_code, link_status, handle").eq("creator_id", s.userId).eq("platform", p.data.platform).maybeSingle();
  const same = existing?.handle.toLowerCase() === handle.toLowerCase();
  if (existing?.link_status === "linked") {
    return fail(same ? "Esa cuenta ya está vinculada." : `Ya tienes vinculada @${existing.handle}. Desvincúlala antes de vincular otra cuenta de ${platformLabel(p.data.platform)}.`);
  }
  // Mismo usuario y pendiente: se mantiene el código (puede que ya lo haya puesto en la bio). Tras un rechazo, uno nuevo.
  const code = same && existing?.link_status === "pending" && existing.link_code ? existing.link_code : makeCode();
  const patch: TablesInsert<"creator_accounts"> = { creator_id: s.userId, platform: p.data.platform, handle, url: profileUrl(p.data.platform, handle), link_code: code, link_status: "pending", link_note: null, link_requested_at: new Date().toISOString(), linked_at: null };
  if (existing && !same) Object.assign(patch, { verified: false, followers: null, median_views_30d: null, median_manual_at: null, mean_views_30d: null, videos_30d: null, measured_at: null, raw: null });
  const { error } = await admin.from("creator_accounts").upsert(patch, { onConflict: "creator_id,platform" });
  if (error) return fail(error.code === "23505" ? TAKEN : toUserError(error, "startLink"));
  if (existing && !same) await recomputeCreatorPrice(s.userId);
  refresh();
  return ok({ code });
}

/**
 * Comprueba el código en la bio. Límite de 1 intento por minuto y 20 al día (#39). Sin lectura automática, avisa al
 * equipo como mucho una vez al día por cuenta.
 */
export async function verifyLink(input: { platform: string }): Promise<ActionResult<{ linked: boolean; message: string }>> {
  const s = await requireRole("creator");
  const p = z.object({ platform: platformSchema }).safeParse(input);
  if (!p.success) return fail("Red no válida.");
  const blocked = await creatorCannot(s.userId, "link");
  if (blocked) return fail(blocked);
  const admin = createAdminClient();
  const { data: acc } = await admin.from("creator_accounts").select("*").eq("creator_id", s.userId).eq("platform", p.data.platform).maybeSingle();
  if (!acc || !acc.link_code || acc.link_status === "unlinked") return fail("Primero escribe tu usuario y copia el código en tu bio.");
  if (acc.link_status === "linked") return ok({ linked: true, message: "Ya está vinculada." });
  if (acc.link_status === "rejected") return fail(`El equipo rechazó esta vinculación${acc.link_note ? `: ${acc.link_note}` : "."} Pulsa «Volver a intentarlo» para conseguir un código nuevo.`);
  const label = platformLabel(acc.platform);

  if (scrapingEnabled(acc.platform)) {
    if (!(await allowed("verify", acc.id))) return fail("Espera un minuto antes de volver a comprobarlo: los cambios en la bio pueden tardar en verse.");
    if (!(await allowed("verifyDay", s.userId))) return fail("Has comprobado muchas veces hoy. Mañana podrás volver a intentarlo, o escríbenos desde Ayuda.");
    const bio = await fetchBio(acc.platform, acc.handle);
    if (bio != null) {
      if (!bio.toUpperCase().includes(acc.link_code.toUpperCase())) {
        return ok({ linked: false, message: `Todavía no vemos el código en tu bio de ${label}. Guarda los cambios, espera un minuto y vuelve a pulsar.` });
      }
      // Solo el servidor marca la cuenta como vinculada, después de leer la bio.
      const { error } = await admin.from("creator_accounts").update({ link_status: "linked", linked_at: new Date().toISOString(), link_note: null }).eq("id", acc.id).eq("creator_id", s.userId).eq("link_status", "pending");
      if (error) return fail(error.code === "23505" ? TAKEN : toUserError(error, "verifyLink"));
      await logActivity(s.userId, "account.linked", "creator_account", acc.id, { platform: acc.platform, handle: acc.handle, auto: true });
      await recomputeCreatorPrice(s.userId);
      refresh();
      return ok({ linked: true, message: "¡Vinculada! Ya puedes quitar el código de tu bio." });
    }
  }
  // Sin lectura automática: queda pendiente para que lo compruebe el equipo (un aviso por cuenta y día).
  await logActivity(s.userId, "account.link_requested", "creator_account", acc.id, { platform: acc.platform, handle: acc.handle });
  const admins = await adminRecipients();
  if (admins.length && (await allowed("linkMail", acc.id))) {
    notifyLater("verifyLink", () =>
      sendEmail(contactNotificationMail(admins, { name: s.profile.full_name ?? s.email, email: s.email, kind: "vinculación", message: `Pide verificar ${label} @${acc.handle} con el código ${acc.link_code}. Revisa Admin → Creadores.` }, `/app/admin/creadores/${s.userId}`)),
    );
  }
  return ok({ linked: false, message: "No hemos podido leer tu bio automáticamente. El equipo comprueba el código a mano y te confirmamos por email en menos de 24 h (no hace falta que vuelvas a pulsar)." });
}

/** Motivo por el que no se puede desvincular la cuenta de esa red (#328), o null. */
async function accountInUse(userId: string, platform: z.infer<typeof platformSchema>): Promise<string | null> {
  const admin = createAdminClient();
  const [{ data: apps }, { data: vids }] = await Promise.all([
    admin.from("campaign_applications").select("id, campaign_id, campaigns!inner(name, status)").eq("creator_id", userId).eq("platform", platform).eq("status", "accepted").in("campaigns.status", ["approved", "active", "paused"]).limit(1),
    admin.from("campaign_videos").select("id, campaign_applications!inner(platform)").eq("creator_id", userId).eq("status", "approved").in("publication_status", ["pending", "submitted", "failed"]).eq("campaign_applications.platform", platform).limit(1),
  ]);
  const label = platformLabel(platform);
  if (apps?.length) {
    const c = apps[0].campaigns as unknown as { name: string } | null;
    return `No puedes desvincular tu cuenta de ${label} mientras participas con ella en «${c?.name ?? "una campaña"}»: tu precio y tu bonus se acordaron con sus views. Si necesitas cambiar de cuenta, escríbenos desde Ayuda.`;
  }
  if (vids?.length) return `No puedes desvincular tu cuenta de ${label}: tienes vídeos aprobados que publicar o verificar desde ella. Si necesitas cambiar de cuenta, escríbenos desde Ayuda.`;
  return null;
}

/** Cancela una vinculación pendiente o rechazada: solo quita el código; la cuenta y sus cifras se quedan (#111). */
export async function cancelLink(input: { platform: string }): Promise<ActionResult> {
  const s = await requireRole("creator");
  const p = z.object({ platform: platformSchema }).safeParse(input);
  if (!p.success) return fail("Red no válida.");
  const blocked = await creatorCannot(s.userId, "link");
  if (blocked) return fail(blocked);
  const { data, error } = await createAdminClient()
    .from("creator_accounts")
    .update({ link_code: null, link_status: "pending", link_note: null, link_requested_at: null })
    .eq("creator_id", s.userId)
    .eq("platform", p.data.platform)
    .in("link_status", ["pending", "rejected"])
    .select("id");
  if (error) return fail(toUserError(error, "cancelLink"));
  if (!data?.length) return fail("No hay ninguna vinculación pendiente que cancelar. Recarga la página.");
  refresh();
  return ok();
}

/**
 * Desvincula una cuenta: borrado lógico (#111). Se conservan las cifras y el historial de mediciones; el precio
 * sugerido se recalcula sin ella. No se puede mientras esté dentro de una campaña con esa red o tenga vídeos
 * aprobados por publicar o verificar en ella (#328): el precio y el bonus se acordaron con las views de esa cuenta.
 */
export async function unlinkAccount(input: { platform: string }): Promise<ActionResult> {
  const s = await requireRole("creator");
  const p = z.object({ platform: platformSchema }).safeParse(input);
  if (!p.success) return fail("Red no válida.");
  const blocked = await creatorCannot(s.userId, "link");
  if (blocked) return fail(blocked);
  const busy = await accountInUse(s.userId, p.data.platform);
  if (busy) return fail(busy);
  const { data, error } = await createAdminClient()
    .from("creator_accounts")
    .update({ link_status: "unlinked", link_code: null, linked_at: null, link_note: null })
    .eq("creator_id", s.userId)
    .eq("platform", p.data.platform)
    .neq("link_status", "unlinked")
    .select("id, handle");
  if (error) return fail(toUserError(error, "unlinkAccount"));
  if (!data?.length) return fail("Esa cuenta ya no está vinculada. Recarga la página.");
  await logActivity(s.userId, "account.unlinked", "creator_account", data[0].id, { platform: p.data.platform, handle: data[0].handle });
  await recomputeCreatorPrice(s.userId);
  refresh();
  return ok();
}
