"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPricingParams } from "@/lib/config";
import { adminRecipients, contactNotificationMail, sendEmail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { formatMoney, proposalRangeFor } from "@/lib/pricing";
import { platformLabel, platformSchema } from "@/lib/platforms";
import { campaignFormats, FORMAT_INFO, FORMATS, parseCpmByFormat } from "@/lib/campaign-formats";
import { allowed, creatorCannot, creatorDisplayName, notifyLater, toUserError } from "@/lib/creator/server";
import { fail, ok, type ActionResult } from "@/lib/creator/result";

/*
 * Propuestas de precio, contraofertas y salida de campañas. Las comprobaciones con carreras posibles (plazas, bolsa,
 * estado de la propuesta) se hacen bajo bloqueo en las funciones RPC; aquí, el perfil, el rango de precio y los avisos.
 */

const notifyOrg = async (orgId: string, subject: string, text: string, campaignId: string, opts: { panel?: boolean; email?: boolean } = {}) => {
  const { notifyOrg: send } = await import("@/lib/campaign-flow");
  // Ya estamos fuera del camino de la respuesta (notifyLater): se espera a los correos.
  await send(orgId, subject, text, `${siteUrl()}/app/artista/campanas/${campaignId}`, { wait: true, ...opts });
};

/** Propone (o cambia) el precio por vídeo en una campaña, con la red con la que participa (#30, #31, #290). */
export async function applyToCampaign(input: { campaign_id: string; price_eur: number; message?: string; platform: string; format?: string | null }): Promise<ActionResult> {
  const s = await requireRole("creator");
  const p = z
    .object({
      campaign_id: z.uuid(),
      price_eur: z.number({ error: "Indica tu precio por vídeo en euros." }).int("Indica tu precio en euros, sin decimales.").min(1, "Indica tu precio por vídeo en euros.").max(100_000, "Ese precio es demasiado alto."),
      message: z.string().trim().max(500, "El mensaje admite 500 caracteres.").optional(),
      platform: platformSchema,
      format: z.enum(FORMATS, { error: "Elige el formato que harás." }).nullish(),
    })
    .safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Revisa la propuesta.");
  const blocked = await creatorCannot(s.userId, "campaigns");
  if (blocked) return fail(blocked);
  if (!(await allowed("proposals", s.userId))) return fail("Has cambiado muchas veces tus propuestas en la última hora. Espera un poco antes de volver a intentarlo.");

  const admin = createAdminClient();
  const [{ data: c }, { data: creator }, { data: accounts }, params] = await Promise.all([
    admin.from("campaigns").select("id, name, org_id, platforms, suggested_min_cents, suggested_max_cents, cpm_eur, cpm_by_format, formats, content_type, selection_mode").eq("id", p.data.campaign_id).maybeSingle(),
    admin.from("creators").select("audience_country, price_cents, suggested_override_cents, macro, macro_price_cents").eq("user_id", s.userId).maybeSingle(),
    admin.from("creator_accounts").select("platform, median_views_30d, verified, link_status").eq("creator_id", s.userId),
    getPricingParams(),
  ]);
  if (!c) return fail("Esta campaña no admite creadores ahora mismo.");
  if (!c.platforms.includes(p.data.platform)) return fail(`Esta campaña no se publica en ${platformLabel(p.data.platform)}.`);
  if (!(accounts ?? []).some((a) => a.platform === p.data.platform && a.link_status === "linked")) {
    return fail(`Primero vincula tu cuenta de ${platformLabel(p.data.platform)} en Cuentas vinculadas: solo pagamos vídeos de cuentas demostradas como tuyas.`);
  }
  // Campaña con CPM (audios del 10/11/2026): propone dentro de la banda CPM ±0,20 sobre su media de views (el trigger
  // de la base de datos lo vuelve a comprobar). Sin CPM, el rango se recalcula aquí con los mismos datos que la ficha.
  const cpm = c.cpm_eur != null ? Number(c.cpm_eur) : null;
  const cents = p.data.price_eur * 100;
  // CPM por formato (13/11/2026): elige un formato de la campaña; como mucho, su precio a CPM del formato + 0,10 (y el
  // máximo por vídeo y lo libre); como poco, el mínimo global. La base de datos lo vuelve a comprobar.
  const byFormat = parseCpmByFormat(c.cpm_by_format);
  const format = p.data.format ?? null;
  const macroCents = creator?.macro ? creator.macro_price_cents : null;
  if (macroCents != null) {
    // Macroinfluencer (16/11/2026): su precio fijo, en cualquier campaña; puede proponer menos, nunca más de lo libre.
    if (byFormat) {
      if (!format) return fail("Elige el formato que harás: " + campaignFormats(c).map((f) => FORMAT_INFO[f].label.toLowerCase()).join(", ") + ".");
      if (!campaignFormats(c).includes(format) || byFormat[format] == null) return fail("Esta campaña no admite ese formato.");
    }
    const { data: freeData } = await admin.rpc("campaign_free_cents", { p_campaign: c.id });
    const free = freeData == null ? null : Number(freeData);
    if (free != null && free < 100) return fail("Esta campaña ya no tiene presupuesto libre para más vídeos.");
    if (cents > macroCents) return fail(`Tu precio fijo es ${formatMoney(macroCents)} por vídeo: propón ese importe o menos.`);
    if (free != null && cents > free) return fail(`En esta campaña quedan ${formatMoney(free)} libres para vídeos: tu precio no puede pasar de ahí.`);
  } else if (byFormat) {
    if (!format) return fail("Elige el formato que harás: " + campaignFormats(c).map((f) => FORMAT_INFO[f].label.toLowerCase()).join(", ") + ".");
    if (!campaignFormats(c).includes(format) || byFormat[format] == null) return fail("Esta campaña no admite ese formato.");
    const { data: band, error: bandError } = await admin.rpc("campaign_format_band_cents", { p_campaign: c.id, p_creator: s.userId, p_platform: p.data.platform, p_format: format }).maybeSingle();
    if (bandError) return fail(toUserError(bandError, "applyToCampaign: banda por formato"));
    const b = (band ?? {}) as { min_cents?: number | null; max_cents?: number | null };
    if (b.min_cents == null || b.max_cents == null) return fail(`En esta campaña tu precio sale de tu media de views y aún no la tenemos medida en ${platformLabel(p.data.platform)}. Revisa tu cuenta en Cuentas vinculadas.`);
    const { data: freeData } = await admin.rpc("campaign_free_cents", { p_campaign: c.id });
    const free = freeData == null ? null : Number(freeData);
    if (free != null && free < Math.max(100, b.min_cents)) return fail("Esta campaña ya no tiene presupuesto libre para más vídeos.");
    const max = free != null ? Math.min(b.max_cents, free) : b.max_cents;
    if (cents > max) return fail(`En esta campaña, con ${FORMAT_INFO[format].label.toLowerCase()}, tu precio puede ser como mucho ${formatMoney(max)}${max < b.max_cents ? " (lo que queda libre)" : ""}.`);
    if (cents < b.min_cents) return fail(`El precio mínimo por vídeo es ${formatMoney(b.min_cents)}.`);
  } else if (cpm != null) {
    const { data: band, error: bandError } = await admin.rpc("campaign_cpm_band_cents", { p_campaign: c.id, p_creator: s.userId, p_platform: p.data.platform }).maybeSingle();
    if (bandError) return fail(toUserError(bandError, "applyToCampaign: banda por CPM"));
    const b = (band ?? {}) as { min_cents?: number | null; max_cents?: number | null };
    if (b.min_cents == null || b.max_cents == null) return fail(`Esta campaña va por CPM: tu precio sale de tu media de views y aún no la tenemos medida en ${platformLabel(p.data.platform)}. Revisa tu cuenta en Cuentas vinculadas.`);
    if (cents < b.min_cents || cents > b.max_cents) return fail(`En esta campaña tu precio tiene que estar entre ${formatMoney(b.min_cents)} y ${formatMoney(b.max_cents)} (según tu media de views y el CPM de la campaña).`);
    // Y nunca más de lo que queda libre en la campaña (como sin CPM); la base de datos lo vuelve a comprobar.
    const { data: freeData } = await admin.rpc("campaign_free_cents", { p_campaign: c.id });
    const free = freeData == null ? null : Number(freeData);
    if (free != null && free < 100) return fail("Esta campaña ya no tiene presupuesto libre para más vídeos.");
    if (free != null && cents > free) return fail(`En esta campaña quedan ${formatMoney(free)} libres para vídeos: tu precio no puede pasar de ahí.`);
  } else {
    // Tope: el máximo por vídeo y lo que queda libre en la campaña (11/11/2026); la base de datos lo vuelve a comprobar.
    const { data: freeData } = await admin.rpc("campaign_free_cents", { p_campaign: c.id });
    const free = freeData == null ? null : Number(freeData);
    const capped = free != null ? { ...c, suggested_max_cents: Math.min(c.suggested_max_cents ?? Number.MAX_SAFE_INTEGER, Math.max(free, 0)) } : c;
    if (free != null && free < 100) return fail("Esta campaña ya no tiene presupuesto libre para más vídeos.");
    const range = proposalRangeFor(accounts ?? [], creator?.audience_country, p.data.platform, capped, creator?.price_cents ?? null, params, creator?.suggested_override_cents ?? null);
    if (cents < range.minCents || cents > range.maxCents) {
      return fail(`Tu precio en esta campaña tiene que estar entre ${formatMoney(range.minCents)} y ${formatMoney(range.maxCents)}${range.confirmed ? " (según las views de tu cuenta vinculada y lo que busca la campaña)" : " (rango por defecto mientras no tengamos tus views medidas en una cuenta vinculada)"}.`);
    }
  }

  const { data: prev } = await admin.from("campaign_applications").select("status").eq("campaign_id", c.id).eq("creator_id", s.userId).maybeSingle();
  // Solo contraoferta el artista (reunión del 07/11/2026): ante una contraoferta, el creador la acepta o se retira.
  if (prev?.status === "countered") return fail("Tienes una contraoferta del artista: acéptala o retírate de la campaña.");
  const { data, error } = await admin.rpc("apply_to_campaign", { p_creator: s.userId, p_campaign: c.id, p_cents: cents, p_message: null, p_platform: p.data.platform, p_format: byFormat ? (format ?? undefined) : undefined });
  if (error) return fail(toUserError(error, "applyToCampaign"));
  const updated = (data as { updated?: boolean } | null)?.updated === true;
  // Como mucho un correo por creador y campaña cada 10 minutos: cambiar el precio varias veces no inunda al artista (#101).
  // El aviso del panel sale siempre; la respuesta a una contraoferta no se limita (es una decisión que espera el artista).
  notifyLater("applyToCampaign", async () => {
    const email = await allowed("proposalMail", `${c.id}:${s.userId}`);
    // Lo que ve la organización: el precio con el sobreprecio y su servicio dentro (como en su panel). Desde el 12/11 ve
    // quién propone (nombre y @).
    const name = await creatorDisplayName(s.userId, s.profile.full_name);
    const [{ orgPriceMoney }, { data: saved }] = await Promise.all([
      import("@/lib/campaign-flow"),
      admin.from("campaign_applications").select("proposed_cents").eq("campaign_id", c.id).eq("creator_id", s.userId).maybeSingle(),
    ]);
    const orgFmt = await orgPriceMoney(c.org_id);
    // «Elegid los creadores por mí»: decide Ritmya. A la organización solo se le informa y el aviso para decidir va al
    // equipo de Ritmya (auditoría 15/11/2026).
    const ritmya = c.selection_mode === "ritmya";
    const what = `${updated ? `${name} ha cambiado su propuesta a` : `${name} propone`} ${orgFmt(saved?.proposed_cents ?? cents)} por vídeo en «${c.name}» (${platformLabel(p.data.platform)}${byFormat && format ? ` · ${FORMAT_INFO[format].label}` : ""})`;
    await notifyOrg(
      c.org_id,
      updated ? `Propuesta actualizada en ${c.name}` : `Nueva propuesta en ${c.name}`,
      ritmya ? `${what}. La decide Ritmya: te avisamos cuando entre en la campaña.` : `${what}. Acéptala, haz una contraoferta o recházala desde tu panel.`,
      `/app/artista/campanas/${c.id}?t=propuestas`,
      { email: email && !ritmya },
    );
    if (ritmya && email) {
      const admins = await adminRecipients();
      if (admins.length) await sendEmail(contactNotificationMail(admins, { name, email: s.email, kind: "propuesta", message: `${updated ? "Ha cambiado su propuesta" : "Propone"} en «${c.name}» (la campaña la decide Ritmya). Decídela en el admin.` }, `/app/admin/campanas/${c.id}`));
    }
  });
  revalidatePath("/app/creador/campanas");
  revalidatePath(`/app/creador/campanas/${c.id}`);
  return ok();
}

/**
 * El creador acepta la contraoferta que ha visto (#36): si el artista la cambió entre medias, falla. Plazas, bolsa,
 * estado de la campaña, plazo de entrega y activación, en la base de datos. Confirmación al creador y aviso al artista.
 */
export async function acceptCounter(input: { campaign_id: string; expected_cents: number }): Promise<ActionResult> {
  const s = await requireRole("creator");
  const p = z.object({ campaign_id: z.uuid(), expected_cents: z.number().int().positive() }).safeParse(input);
  if (!p.success) return fail("Datos no válidos. Recarga la página.");
  const blocked = await creatorCannot(s.userId, "campaigns");
  if (blocked) return fail(blocked);
  // Misma lógica que el resto de decisiones de propuestas (src/lib/campaign-flow.ts): email al creador y al equipo.
  const { acceptCounterOffer } = await import("@/lib/campaign-flow");
  const r = await acceptCounterOffer(s.userId, p.data.campaign_id, p.data.expected_cents);
  if (!r.ok) return fail(r.error ?? "No se ha podido aceptar.");
  revalidatePath("/app/creador", "layout");
  revalidatePath("/app/artista", "layout");
  return ok();
}

/** Retira la propuesta o deja la campaña (si ya estaba dentro, avisa al artista y al equipo). */
export async function withdrawApplication(input: { campaign_id: string; reason?: string }): Promise<ActionResult> {
  const s = await requireRole("creator");
  const p = z.object({ campaign_id: z.uuid(), reason: z.string().trim().max(500, "El motivo admite 500 caracteres.").optional() }).safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Datos no válidos.");
  const admin = createAdminClient();
  const { data: before } = await admin.from("campaign_applications").select("status").eq("campaign_id", p.data.campaign_id).eq("creator_id", s.userId).maybeSingle();
  const { data, error } = await admin.rpc("withdraw_application", { p_creator: s.userId, p_campaign: p.data.campaign_id, p_reason: p.data.reason || null });
  if (error) return fail(toUserError(error, "withdrawApplication"));
  // Se retira ante una contraoferta: la organización esperaba su respuesta (auditoría 15/11/2026).
  if (before?.status === "countered" && !(data as { was_in: boolean }).was_in) {
    notifyLater("withdrawApplication", async () => {
      const name = await creatorDisplayName(s.userId, s.profile.full_name);
      const { data: c } = await admin.from("campaigns").select("name, org_id").eq("id", p.data.campaign_id).maybeSingle();
      if (!c) return;
      await notifyOrg(c.org_id, `${name} no acepta la contraoferta`, `${name} se ha retirado de «${c.name}» en lugar de aceptar la contraoferta${p.data.reason ? `: ${p.data.reason}` : "."}`, `/app/artista/campanas/${p.data.campaign_id}?t=propuestas`);
    });
  }
  if ((data as { was_in: boolean }).was_in) {
    const reason = p.data.reason ? `: ${p.data.reason}` : "";
    notifyLater("withdrawApplication", async () => {
      const name = await creatorDisplayName(s.userId, s.profile.full_name);
      const { data: c } = await admin.from("campaigns").select("name, org_id").eq("id", p.data.campaign_id).maybeSingle();
      if (!c) return;
      await notifyOrg(c.org_id, `${name} ha dejado ${c.name}`, `${name} ha dejado la campaña «${c.name}»${reason}. Sus vídeos ya aprobados se mantienen.`, `/app/artista/campanas/${p.data.campaign_id}?t=creadores`);
      const admins = await adminRecipients();
      if (admins.length) await sendEmail(contactNotificationMail(admins, { name, email: s.email, kind: "deja campaña", message: `Ha dejado «${c.name}»${reason}.` }, `/app/admin/campanas/${p.data.campaign_id}`));
    });
  }
  revalidatePath("/app/creador", "layout");
  revalidatePath("/app/artista", "layout");
  return ok();
}
