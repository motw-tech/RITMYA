"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPricingParams } from "@/lib/config";
import { adminEmails, contactNotificationMail, sendEmail, simpleMail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { deliveryLabel } from "@/lib/economics";
import { formatMoney, proposalRangeFor } from "@/lib/pricing";
import { platformLabel, platformSchema } from "@/lib/platforms";
import { allowed, creatorCannot, notifyLater, toUserError } from "@/lib/creator/server";
import { fail, ok, type ActionResult } from "@/lib/creator/result";

/*
 * Propuestas de precio, contraofertas y salida de campañas. Las comprobaciones con carreras posibles (plazas, bolsa,
 * estado de la propuesta) se hacen bajo bloqueo en las funciones RPC; aquí, el perfil, el rango de precio y los avisos.
 */

const notifyOrg = async (orgId: string, subject: string, text: string, campaignId: string) => {
  const { notifyOrg: send } = await import("@/lib/campaign-flow");
  await send(orgId, subject, text, `${siteUrl()}/app/artista/campanas/${campaignId}`);
};

/** Propone (o cambia) el precio por vídeo en una campaña, con la red con la que participa (#30, #31, #290). */
export async function applyToCampaign(input: { campaign_id: string; price_eur: number; message?: string; platform: string }): Promise<ActionResult> {
  const s = await requireRole("creator");
  const p = z
    .object({
      campaign_id: z.uuid(),
      price_eur: z.number({ error: "Indica tu precio por vídeo en euros." }).int("Indica tu precio en euros, sin decimales.").min(1, "Indica tu precio por vídeo en euros.").max(100_000, "Ese precio es demasiado alto."),
      message: z.string().trim().max(500, "El mensaje admite 500 caracteres.").optional(),
      platform: platformSchema,
    })
    .safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Revisa la propuesta.");
  const blocked = await creatorCannot(s.userId, "campaigns");
  if (blocked) return fail(blocked);
  if (!(await allowed("proposals", s.userId))) return fail("Has cambiado muchas veces tus propuestas en la última hora. Espera un poco antes de volver a intentarlo.");

  const admin = createAdminClient();
  const [{ data: c }, { data: creator }, { data: accounts }, params] = await Promise.all([
    admin.from("campaigns").select("id, name, org_id, platforms, suggested_min_cents, suggested_max_cents").eq("id", p.data.campaign_id).maybeSingle(),
    admin.from("creators").select("audience_country, price_cents").eq("user_id", s.userId).maybeSingle(),
    admin.from("creator_accounts").select("platform, median_views_30d, verified, link_status").eq("creator_id", s.userId),
    getPricingParams(),
  ]);
  if (!c) return fail("Esta campaña no admite creadores ahora mismo.");
  if (!c.platforms.includes(p.data.platform)) return fail(`Esta campaña no se publica en ${platformLabel(p.data.platform)}.`);
  if (!(accounts ?? []).some((a) => a.platform === p.data.platform && a.link_status === "linked")) {
    return fail(`Primero vincula tu cuenta de ${platformLabel(p.data.platform)} en Cuentas vinculadas: solo pagamos vídeos de cuentas demostradas como tuyas.`);
  }
  // El rango se recalcula aquí con los mismos datos que la ficha: views de la cuenta vinculada y orientación de la campaña.
  const range = proposalRangeFor(accounts ?? [], creator?.audience_country, p.data.platform, c, creator?.price_cents ?? null, params);
  const cents = p.data.price_eur * 100;
  if (cents < range.minCents || cents > range.maxCents) {
    return fail(`Tu precio en esta campaña tiene que estar entre ${formatMoney(range.minCents)} y ${formatMoney(range.maxCents)}${range.confirmed ? " (según las views de tu cuenta vinculada y lo que busca la campaña)" : " (rango por defecto mientras no tengamos tus views medidas en una cuenta vinculada)"}.`);
  }

  const { data, error } = await admin.rpc("apply_to_campaign", { p_creator: s.userId, p_campaign: c.id, p_cents: cents, p_message: p.data.message || null, p_platform: p.data.platform });
  if (error) return fail(toUserError(error, "applyToCampaign"));
  const updated = (data as { updated?: boolean } | null)?.updated === true;
  const name = s.profile.full_name ?? "Un creador";
  // Como mucho un correo por creador y campaña cada 10 minutos: cambiar el precio varias veces no inunda al artista (#101).
  notifyLater("applyToCampaign", async () => {
    if (!(await allowed("proposalMail", `${c.id}:${s.userId}`))) return;
    await notifyOrg(
      c.org_id,
      updated ? `Propuesta actualizada en ${c.name}` : `Nueva propuesta en ${c.name}`,
      `${name} ${updated ? "ha cambiado su propuesta a" : "propone"} ${formatMoney(cents)} por vídeo en «${c.name}» (${platformLabel(p.data.platform)}). Acéptala, haz una contraoferta o recházala desde tu panel.`,
      c.id,
    );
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
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("accept_counter", { p_creator: s.userId, p_campaign: p.data.campaign_id, p_expected_cents: p.data.expected_cents });
  if (error) return fail(toUserError(error, "acceptCounter"));
  const r = data as { price_cents: number; delivery_days: number; deadline_at: string };
  const { data: c } = await admin.from("campaigns").select("id, name, org_id").eq("id", p.data.campaign_id).maybeSingle();
  if (c) {
    const name = s.profile.full_name ?? "Un creador";
    notifyLater("acceptCounter", async () => {
      await sendEmail(simpleMail(s.email, `¡Estás dentro! ${c.name}`, `Has aceptado ${formatMoney(r.price_cents)} por vídeo en «${c.name}». Tienes ${deliveryLabel(r.delivery_days)} para subir tu primer vídeo.`, { label: "Subir mi vídeo", href: `${siteUrl()}/app/creador/campanas/${c.id}` }));
      await notifyOrg(c.org_id, `${name} ha aceptado tu contraoferta en ${c.name}`, `${name} ha aceptado ${formatMoney(r.price_cents)} por vídeo en «${c.name}». Ya está dentro de la campaña.`, c.id);
    });
  }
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
  const { data, error } = await admin.rpc("withdraw_application", { p_creator: s.userId, p_campaign: p.data.campaign_id, p_reason: p.data.reason || null });
  if (error) return fail(toUserError(error, "withdrawApplication"));
  if ((data as { was_in: boolean }).was_in) {
    const name = s.profile.full_name ?? "Un creador";
    const reason = p.data.reason ? `: ${p.data.reason}` : "";
    notifyLater("withdrawApplication", async () => {
      const { data: c } = await admin.from("campaigns").select("name, org_id").eq("id", p.data.campaign_id).maybeSingle();
      if (!c) return;
      await notifyOrg(c.org_id, `${name} ha dejado ${c.name}`, `${name} ha dejado la campaña «${c.name}»${reason}. Sus vídeos ya aprobados se mantienen.`, p.data.campaign_id);
      const admins = adminEmails();
      if (admins.length) await sendEmail(contactNotificationMail(admins, { name, email: s.email, kind: "deja campaña", message: `Ha dejado «${c.name}»${reason}.` }));
    });
  }
  revalidatePath("/app/creador", "layout");
  revalidatePath("/app/artista", "layout");
  return ok();
}
