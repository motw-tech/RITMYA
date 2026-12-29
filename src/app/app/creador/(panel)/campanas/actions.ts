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
import { campaignFormats, FORMAT_INFO, FORMATS, parseCpmByFormat, pricingFormat } from "@/lib/campaign-formats";
import { MIN_PRICE_CENTS } from "@/lib/cpm-tiers";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { cleanBoostCode } from "@/lib/boost-code";
import { targetProblem } from "@/lib/campaign-target";
import { allowed, creatorCannot, creatorDisplayName, notifyLater, toUserError } from "@/lib/creator/server";
import { fail, ok, type ActionResult } from "@/lib/creator/result";
import { ageApplyError } from "@/lib/creator/demographics";
import { eurAmountSchema, eurToCents } from "@/lib/money-input";

/*
 * Propuestas de precio, contraofertas y salida de campañas. Las comprobaciones con carreras posibles (plazas, bolsa,
 * estado de la propuesta) se hacen bajo bloqueo en las funciones RPC; aquí, el perfil, el rango de precio y los avisos.
 */

/**
 * `href`: la ruta del panel del artista (/app/artista/campanas/…?t=…). Hasta el 19/11/2026 se le anteponía otra vez
 * /app/artista/campanas/ y los avisos de propuesta, retirada y baja llevaban a una página que no existe.
 */
const notifyOrg = async (orgId: string, subject: string, text: string, href: string, opts: { panel?: boolean; email?: boolean } = {}) => {
  const { notifyOrg: send } = await import("@/lib/campaign-flow");
  // Ya estamos fuera del camino de la respuesta (notifyLater): se espera a los correos.
  await send(orgId, subject, text, `${siteUrl()}${href.startsWith("/") ? href : `/app/artista/campanas/${href}`}`, { wait: true, ...opts });
};

/** Propone (o cambia) el precio por vídeo en una campaña, con la red con la que participa (#30, #31, #290). */
export async function applyToCampaign(input: { campaign_id: string; price_eur: number; message?: string; platform: string; format?: string | null }): Promise<ActionResult> {
  const s = await requireRole("creator");
  const p = z
    .object({
      campaign_id: z.uuid(),
      // Con céntimos (C10 de la auditoría de Joan): «12,50 €» es 1.250 céntimos.
      price_eur: eurAmountSchema({ min: 1, max: 100_000, required: "Indica tu precio por vídeo en euros.", minText: "El precio mínimo por vídeo es 1 €.", maxText: "Ese precio es demasiado alto." }),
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
    admin.from("campaigns").select("id, name, org_id, platforms, suggested_min_cents, suggested_max_cents, cpm_eur, cpm_by_format, formats, content_type, selection_mode, target_gender, target_cities").eq("id", p.data.campaign_id).maybeSingle(),
    admin.from("creators").select("audience_country, price_cents, suggested_override_cents, gender, city, birth_date").eq("user_id", s.userId).maybeSingle(),
    admin.from("creator_accounts").select("platform, median_views_30d, verified, link_status").eq("creator_id", s.userId),
    getPricingParams(),
  ]);
  if (!c) return fail("Esta campaña no admite creadores ahora mismo.");
  // 18 años o más (C3 de la auditoría de Joan). La base de datos para a los menores; sin fecha, se para aquí.
  const ageProblem = ageApplyError(creator?.birth_date);
  if (ageProblem) return fail(ageProblem);
  if (!c.platforms.includes(p.data.platform)) return fail(`Esta campaña no se publica en ${platformLabel(p.data.platform)}.`);
  if (!(accounts ?? []).some((a) => a.platform === p.data.platform && a.link_status === "linked")) {
    return fail(`Primero vincula tu cuenta de ${platformLabel(p.data.platform)} en Cuenta de TikTok: solo pagamos vídeos de cuentas demostradas como tuyas.`);
  }
  // Precio dentro del rango del creador (19/11/2026, sin CPM de campaña): su tramo de views con el formato que hará
  // (cpm-tiers), sin pasar del máximo por vídeo ni de lo libre. Con CPM por formato elige uno de la campaña; en las
  // campañas anteriores, el formato de pricingFormat. La base de datos lo vuelve a comprobar.
  const cents = eurToCents(p.data.price_eur);
  const byFormat = parseCpmByFormat(c.cpm_by_format);
  const format = p.data.format ?? null;
  if (byFormat) {
    if (!format) return fail("Elige el formato que harás: " + campaignFormats(c).map((f) => FORMAT_INFO[f].label.toLowerCase()).join(", ") + ".");
    if (!campaignFormats(c).includes(format) || byFormat[format] == null) return fail("Esta campaña no admite ese formato.");
  }
  const priceFormat = byFormat ? format! : pricingFormat(format, c);
  // Las campañas anteriores sin ningún CPM siguen con su rango de siempre (abajo).
  const tiered = !!byFormat || c.cpm_eur != null;
  const { data: band, error: bandError } = tiered ? await admin.rpc("campaign_format_band_cents", { p_campaign: c.id, p_creator: s.userId, p_platform: p.data.platform, p_format: priceFormat }).maybeSingle() : { data: null, error: null };
  if (bandError) return fail(toUserError(bandError, "applyToCampaign: rango"));
  const b = (band ?? {}) as { min_cents?: number | null; max_cents?: number | null };
  const { data: freeData } = await admin.rpc("campaign_free_cents", { p_campaign: c.id });
  const free = freeData == null ? null : Number(freeData);
  let storedFormat: string | undefined = byFormat ? (format ?? undefined) : undefined;
  if (b.min_cents != null && b.max_cents != null) {
    if (free != null && free < 100) return fail("Esta campaña ya no tiene presupuesto libre para más vídeos.");
    const max = free != null ? Math.min(b.max_cents, free) : b.max_cents;
    // Por abajo, el mínimo de su rango (A2 de la auditoría de Joan, 06/12/2026; sin la casilla block_below_range, desde 1 €).
    // Por arriba, el máximo de su tramo. La base de datos lo vuelve a comprobar y guarda el rango en la propuesta.
    if (cents < MIN_PRICE_CENTS) return fail("El precio mínimo por vídeo es 1 €.");
    if ((await getCampaignFlow()).block_below_range && cents < b.min_cents) return fail(`Con ${FORMAT_INFO[priceFormat].label.toLowerCase()}, tu precio tiene que estar entre ${formatMoney(b.min_cents)} y ${formatMoney(b.max_cents)} (según tu mediana de views).`);
    if (cents > max) return fail(max < b.max_cents ? "Al artista le queda poco presupuesto en esta campaña: prueba con un precio más bajo." : `Con ${FORMAT_INFO[priceFormat].label.toLowerCase()}, en esta campaña puedes pedir como mucho ${formatMoney(max)}.`);
    // El formato con el que se ha calculado su rango queda en la propuesta (el artista ve el mismo rango).
    storedFormat = priceFormat;
  } else if (tiered) {
    return fail(`En esta campaña tu precio sale de tu mediana de views y aún no la tenemos medida en ${platformLabel(p.data.platform)}. Revisa tu cuenta en Cuenta de TikTok.`);
  } else {
    // Campañas anteriores sin ningún CPM: el rango de siempre (máximo por vídeo y lo libre).
    const capped = free != null ? { ...c, suggested_max_cents: Math.min(c.suggested_max_cents ?? Number.MAX_SAFE_INTEGER, Math.max(free, 0)) } : c;
    if (free != null && free < 100) return fail("Esta campaña ya no tiene presupuesto libre para más vídeos.");
    const range = proposalRangeFor(accounts ?? [], creator?.audience_country, p.data.platform, capped, creator?.price_cents ?? null, params, creator?.suggested_override_cents ?? null);
    if (cents < MIN_PRICE_CENTS) return fail("El precio mínimo por vídeo es 1 €.");
    if (cents > range.maxCents) return fail("Ese precio supera el máximo que paga el artista en esta campaña: prueba con uno más bajo.");
  }

  const { data: prev } = await admin.from("campaign_applications").select("status").eq("campaign_id", c.id).eq("creator_id", s.userId).maybeSingle();
  // Quién puede participar (especificación de RITMYA): solo al entrar; quien ya tenía propuesta puede cambiar su precio.
  const notForYou = prev ? null : targetProblem(c, creator ?? {});
  if (notForYou) return fail(notForYou);
  // Solo contraoferta el artista (reunión del 07/11/2026): ante una contraoferta, el creador la acepta o se retira.
  if (prev?.status === "countered") return fail("Tienes una contraoferta del artista: acéptala o retírate de la campaña.");
  const { data, error } = await admin.rpc("apply_to_campaign", { p_creator: s.userId, p_campaign: c.id, p_cents: cents, p_message: null, p_platform: p.data.platform, p_format: storedFormat });
  if (error) return fail(toUserError(error, "applyToCampaign"));
  const updated = (data as { updated?: boolean } | null)?.updated === true;
  // Como mucho un correo por creador y campaña cada 10 minutos: cambiar el precio varias veces no inunda al artista (#101).
  // El aviso del panel sale siempre; la respuesta a una contraoferta no se limita (es una decisión que espera el artista).
  notifyLater("applyToCampaign", async () => {
    const email = await allowed("proposalMail", `${c.id}:${s.userId}`);
    // Lo que ve la organización: el precio con el sobreprecio y su servicio dentro (como en su panel). Desde el 12/11 ve
    // quién propone (nombre y @).
    const name = await creatorDisplayName(s.userId, s.profile.full_name);
    const [{ campaignMoney }, { data: saved }] = await Promise.all([
      import("@/lib/campaign-flow"),
      admin.from("campaign_applications").select("proposed_cents").eq("campaign_id", c.id).eq("creator_id", s.userId).maybeSingle(),
    ]);
    const orgFmt = await campaignMoney(c.id, c.org_id);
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

/** Cambia el formato con el que participa, antes de enviar el vídeo y al mismo precio (creator_change_format). */
export async function changeFormat(input: { campaign_id: string; format: string }): Promise<ActionResult<string>> {
  const s = await requireRole("creator");
  const p = z.object({ campaign_id: z.uuid(), format: z.enum(FORMATS, { error: "Formato no válido." }) }).safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Datos no válidos.");
  const { data, error } = await createAdminClient().rpc("creator_change_format", { p_creator: s.userId, p_campaign: p.data.campaign_id, p_format: p.data.format });
  if (error) return fail(toUserError(error, "changeFormat"));
  const r = data as { campaign_name: string; org_id: string; to: typeof p.data.format };
  const label = FORMAT_INFO[r.to].label;
  notifyLater("changeFormat", async () => {
    const name = await creatorDisplayName(s.userId, s.profile.full_name);
    await notifyOrg(r.org_id, `${name} cambia de formato · ${r.campaign_name}`, `${name} hará ${label.toLowerCase()} en «${r.campaign_name}», al mismo precio.`, `/app/artista/campanas/${p.data.campaign_id}?t=creadores`, { email: false });
  });
  revalidatePath("/app/creador", "layout");
  revalidatePath("/app/artista", "layout");
  return ok(`Ahora participas con ${label}. Mira los requisitos: pueden ser distintos.`);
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

/** Boost code (especificación de RITMYA): el creador pega el código de Spark Ads que le ha pedido el artista. */
export async function sendBoostCode(input: { video_id: string; code: string }): Promise<ActionResult> {
  const s = await requireRole("creator");
  const p = z.object({ video_id: z.uuid(), code: z.string().max(2000) }).safeParse(input);
  if (!p.success) return fail("Datos no válidos. Recarga la página.");
  // Como las demás acciones de campaña: un creador suspendido no actúa en ellas (auditoría post-Joan).
  const blocked = await creatorCannot(s.userId, "campaigns");
  if (blocked) return fail(blocked);
  const clean = cleanBoostCode(p.data.code);
  if ("error" in clean) return fail(clean.error);
  const admin = createAdminClient();
  const { data: v } = await admin.from("campaign_videos").select("id, creator_id, campaign_id, boost_requested_at, boost_code").eq("id", p.data.video_id).maybeSingle();
  if (!v || v.creator_id !== s.userId) return fail("No encontramos ese vídeo.");
  if (!v.boost_requested_at) return fail("El artista no te ha pedido el boost code de este vídeo.");
  if (v.boost_code) return fail("Ya lo enviaste.");
  // Solo si sigue sin código: un doble envío no lo pisa.
  const { data: upd, error } = await admin.from("campaign_videos").update({ boost_code: clean.code, boost_sent_at: new Date().toISOString() }).eq("id", v.id).is("boost_code", null).select("id");
  if (error) return fail(toUserError(error, "sendBoostCode"));
  if (!upd?.length) return fail("Ya lo enviaste.");
  notifyLater("sendBoostCode", async () => {
    const name = await creatorDisplayName(s.userId, s.profile.full_name);
    const { data: c } = await admin.from("campaigns").select("name, org_id").eq("id", v.campaign_id).maybeSingle();
    if (!c) return;
    await notifyOrg(c.org_id, `${name} te ha enviado el boost code`, `${name} ha enviado el boost code de su vídeo en «${c.name}». Lo tienes en los vídeos aprobados de la campaña para copiarlo.`, `/app/artista/campanas/${v.campaign_id}?t=videos&estado=aprobados`);
  });
  // Sin revalidar el panel del creador: la tarjeta se queda con «Boost code enviado a …» (al volver ya no sale).
  revalidatePath("/app/artista", "layout");
  return ok();
}
