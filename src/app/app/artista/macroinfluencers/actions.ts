"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { orgGuard } from "@/lib/orgs";
import { closeCampaign, orgFreeBalance } from "@/lib/campaign-flow";
import { sendEmail, simpleMail } from "@/lib/email";
import { userContact } from "@/lib/notify";
import { formatMoney } from "@/lib/pricing";
import { toOrgGross } from "@/lib/economics";
import { platformLabel, platformSchema } from "@/lib/platforms";
import { siteUrl } from "@/lib/env";
import { dbErrorMessage, logActivity, reportError } from "@/lib/db";
import { todayMadrid } from "@/lib/creator/rules";

export interface MacroResult {
  ok: boolean;
  error?: string;
  info?: string;
}
const fail = (error: string): MacroResult => ({ ok: false, error });

const MAX_VIDEOS = 20;
const schema = z.object({
  org_id: z.string().uuid("Organización no válida."),
  creator_id: z.string().uuid("Creador no válido."),
  name: z.string().trim().min(2, "Ponle un nombre (mínimo 2 letras).").max(120, "Nombre: máximo 120 caracteres."),
  song_title: z.string().trim().max(120, "Canción: máximo 120 caracteres.").optional(),
  sound_url: z.union([z.literal(""), z.string().trim().url("Enlace no válido.").max(400)]).optional(),
  brief: z.string().trim().min(10, "Cuéntale qué quieres en el vídeo (mínimo 10 caracteres).").max(4000, "Máximo 4.000 caracteres."),
  platform: platformSchema,
  videos: z.number().int("Número de vídeos entero.").min(1, "Mínimo 1 vídeo.").max(MAX_VIDEOS, `Máximo ${MAX_VIDEOS} vídeos.`),
  end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida.").optional().or(z.literal("")),
});
export type MacroProposalInput = z.input<typeof schema>;

/**
 * Propuesta a un macroinfluencer (16/11/2026): una campaña especial (kind 'macro') de un solo creador con N vídeos a su
 * precio fijo, aparte de las campañas normales (sin premios ni negociación). Su bolsa (N × precio) se reserva del saldo
 * de la organización: sin saldo suficiente no se envía. Al creador le llega como una propuesta cerrada: la acepta o la
 * rechaza (si la rechaza, la campaña se cancela y el saldo vuelve a estar libre). Mueve dinero: permiso «money».
 */
export async function proposeToMacro(input: MacroProposalInput): Promise<MacroResult> {
  const p = schema.safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Revisa la propuesta.");
  const d = p.data;
  const g = await orgGuard({ orgId: d.org_id }, "money");
  if (!g.ok) return fail(g.error);
  const today = todayMadrid();
  if (d.end_date && d.end_date <= today) return fail("La fecha límite tiene que ser posterior a hoy.");
  const admin = createAdminClient();
  const [{ data: org }, { data: cr }, { data: acc }] = await Promise.all([
    admin.from("organizations").select("id, name, review_status, service_pct").eq("id", d.org_id).maybeSingle(),
    admin.from("creators").select("user_id, display_name, macro, macro_price_cents, macro_fee_pct, review_status").eq("user_id", d.creator_id).maybeSingle(),
    admin.from("creator_accounts").select("handle").eq("creator_id", d.creator_id).eq("platform", d.platform).eq("link_status", "linked").limit(1),
  ]);
  if (!org) return fail("Organización no encontrada.");
  if (org.review_status !== "approved") return fail("Estamos revisando tu cuenta: podrás proponer en cuanto la aceptemos.");
  if (!cr?.macro || cr.macro_price_cents == null || cr.review_status !== "approved") return fail("Este creador ya no está disponible como macroinfluencer.");
  if (!acc?.length) return fail(`Este creador no tiene vinculada su cuenta de ${platformLabel(d.platform)}.`);

  const unit = cr.macro_price_cents;
  const total = unit * d.videos;
  const pct = Number(org.service_pct) || 0;
  let free: number;
  try {
    free = await orgFreeBalance(org.id);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "No se ha podido leer tu saldo.");
  }
  if (free < total) {
    return fail(`No tienes saldo libre suficiente: te faltan ${formatMoney(toOrgGross(total - Math.max(free, 0), pct))}. Añade saldo en «Saldo y facturas» y vuelve a enviarla.`);
  }

  const now = new Date().toISOString();
  const { data: c, error: ce } = await admin
    .from("campaigns")
    .insert({
      org_id: org.id,
      name: d.name,
      kind: "macro",
      macro_creator_id: cr.user_id,
      status: "approved",
      budget_cents: total,
      max_videos_per_creator: d.videos,
      max_creators: 1,
      platforms: [d.platform],
      brief: d.brief,
      song_title: d.song_title || null,
      sound_url: d.sound_url || null,
      end_date: d.end_date || null,
      selection_mode: "artist",
      review_mode: "artist",
      platform_pct: 0,
      creator_pct: 0,
      created_by: g.s.userId,
      submitted_by: g.s.userId,
      submitted_at: now,
    })
    .select("id, name, end_date")
    .single();
  if (ce || !c) return fail(ce ? dbErrorMessage(ce) : "No se ha podido crear la propuesta.");
  const note = `Propuesta directa: ${d.videos} vídeo${d.videos === 1 ? "" : "s"} a tu precio fijo.`;
  const { error: ae } = await admin.from("campaign_applications").insert({
    campaign_id: c.id,
    creator_id: cr.user_id,
    status: "countered",
    proposed_cents: unit,
    counter_cents: unit,
    counter_note: note,
    markup_pct: 0,
    ...(cr.macro_fee_pct != null ? { creator_fee_pct: Number(cr.macro_fee_pct) } : {}),
    platform: d.platform,
    decided_by: g.s.userId,
    decided_at: now,
  });
  if (ae) {
    await admin.from("campaigns").delete().eq("id", c.id);
    return fail(dbErrorMessage(ae));
  }
  await logActivity(g.s.userId, "macro.proposed", "campaign", c.id, { creator: cr.user_id, videos: d.videos, unit_cents: unit, total_cents: total });

  // Aviso al creador (lo que cobra él: su precio fijo, menos su comisión).
  const to = await userContact(cr.user_id).catch(() => null);
  if (to?.email) {
    const text = `${org.name} te propone ${d.videos} vídeo${d.videos === 1 ? "" : "s"} en ${platformLabel(d.platform)} para «${c.name}», a tu precio fijo de ${formatMoney(unit)} por vídeo${c.end_date ? `, con fecha límite el ${c.end_date.split("-").reverse().join("/")}` : ""}. Entra para aceptarla o rechazarla.`;
    await sendEmail(simpleMail(to.email, `Propuesta de ${org.name}`, text, { label: "Ver la propuesta", href: `${siteUrl()}/app/creador/campanas/${c.id}` }, "macro.proposal"), { creator_id: cr.user_id }).catch((e) => reportError("proposeToMacro: aviso al creador", e));
  }
  refresh(c.id);
  return { ok: true, info: `Propuesta enviada a ${cr.display_name || "el creador"}. Te avisamos cuando responda.` };
}

/** Retirar una propuesta que el macroinfluencer aún no ha aceptado: la campaña se cancela y el saldo queda libre. */
export async function withdrawMacroProposal(input: { campaign_id: string }): Promise<MacroResult> {
  const id = z.string().uuid().safeParse(input.campaign_id);
  if (!id.success) return fail("Propuesta no válida.");
  const g = await orgGuard({ campaignId: id.data }, "money");
  if (!g.ok) return fail(g.error);
  const admin = createAdminClient();
  const [{ data: c }, { data: app }] = await Promise.all([
    admin.from("campaigns").select("id, kind, status, name").eq("id", id.data).maybeSingle(),
    admin.from("campaign_applications").select("status, counter_note, creator_id").eq("campaign_id", id.data).maybeSingle(),
  ]);
  if (!c || c.kind !== "macro") return fail("Propuesta no encontrada.");
  const answered = "El creador ya ha respondido: si necesitas cancelarla, escríbenos desde Ayuda.";
  if (app?.status !== "countered") return fail(answered);
  // Primero se retira la propuesta, solo si sigue sin respuesta: así, si el creador la acepta a la vez, o gana él
  // (y no se cancela una campaña ya aceptada) o accept_counter la encuentra retirada.
  const { data: taken, error: we } = await admin.from("campaign_applications").update({ status: "withdrawn", counter_note: "Propuesta retirada por la organización." }).eq("campaign_id", c.id).eq("status", "countered").select("id");
  if (we) return fail(dbErrorMessage(we));
  if (!taken?.length) return fail(answered);
  const r = await closeCampaign({ id: g.s.userId, name: g.s.profile.full_name || g.s.email, email: g.s.email }, "org", c.id, "La organización ha retirado la propuesta.");
  if (!r.ok) {
    // Sin cerrar la campaña, la propuesta vuelve a estar pendiente (si no, quedaría retirada con la bolsa reservada).
    await admin.from("campaign_applications").update({ status: "countered", counter_note: app.counter_note }).eq("id", taken[0].id).eq("status", "withdrawn");
    return fail(r.error ?? "No se ha podido retirar.");
  }
  // close_campaign solo avisa a quien tiene la propuesta abierta, y esta ya está retirada: se le avisa aquí.
  const to = await userContact(app.creator_id).catch(() => null);
  if (to?.email) await sendEmail(simpleMail(to.email, `Propuesta retirada · ${c.name}`, `La organización ha retirado su propuesta para «${c.name}». No tienes que hacer nada.`, { label: "Ver campañas", href: `${siteUrl()}/app/creador/campanas` }, "macro.withdrawn"), { creator_id: app.creator_id }).catch((e) => reportError("withdrawMacroProposal: aviso al creador", e));
  refresh(c.id);
  return { ok: true, info: "Propuesta retirada: el saldo vuelve a estar libre." };
}

function refresh(campaignId: string) {
  revalidatePath("/app/artista", "layout");
  revalidatePath(`/app/admin/campanas/${campaignId}`);
  revalidatePath("/app/admin");
  revalidatePath("/app/creador", "layout");
}
