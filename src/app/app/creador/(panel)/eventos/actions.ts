"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/env";
import { hitLimit } from "@/lib/rate-limit";
import { creatorCannot, creatorDisplayName, notifyLater, toUserError } from "@/lib/creator/server";
import { fail, ok, type ActionResult } from "@/lib/creator/result";
import { notifyOrg } from "@/lib/notify";
import { EVENT_LIMITS } from "@/lib/events";
import { orgEventHref } from "@/lib/event-flow";
import { ageApplyError } from "@/lib/creator/demographics";

/*
 * Eventos del creador: apuntarse y cancelar su solicitud. Plazas, fecha límite y estado del evento se comprueban bajo
 * bloqueo en event_apply / event_withdraw; aquí, el perfil, los límites de uso y los avisos a la organización.
 */

/** Cambios de solicitud por hora y correos a la organización por evento (el aviso del panel sale siempre). */
const APPLY_LIMIT = { max: 20, window: 3600 };
const ORG_MAIL_LIMIT = { max: 1, window: 600 };

function refresh(eventId: string) {
  revalidatePath("/app/creador/eventos");
  revalidatePath(`/app/creador/eventos/${eventId}`);
  revalidatePath("/app/artista", "layout");
}

export async function applyToEvent(input: { event_id: string; message?: string }): Promise<ActionResult> {
  const s = await requireRole("creator");
  const p = z.object({ event_id: z.uuid(), message: z.string().trim().max(EVENT_LIMITS.message, `El mensaje admite ${EVENT_LIMITS.message} caracteres.`).optional() }).safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Revisa la solicitud.");
  const blocked = await creatorCannot(s.userId, "campaigns");
  if (blocked) return fail(blocked.replace("participar en campañas", "apuntarte a eventos"));
  const admin = createAdminClient();
  // 18 años o más, como en las campañas (C3c de la auditoría de Joan): sin fecha o menor, no se apunta.
  const { data: creator, error: ce } = await admin.from("creators").select("birth_date").eq("user_id", s.userId).maybeSingle();
  if (ce) return fail(toUserError(ce, "applyToEvent"));
  const ageProblem = ageApplyError(creator?.birth_date, new Date(), "eventos");
  if (ageProblem) return fail(ageProblem);
  if (!(await hitLimit(`creator:events:${s.userId}`, APPLY_LIMIT))) return fail("Has hecho muchos cambios en la última hora. Espera un poco antes de volver a intentarlo.");
  const { data, error } = await admin.rpc("event_apply", { p_creator: s.userId, p_event: p.data.event_id, p_message: p.data.message || null });
  if (error) return fail(toUserError(error, "applyToEvent"));
  const r = data as { org_id: string; title: string };
  notifyLater("applyToEvent", async () => {
    const name = await creatorDisplayName(s.userId, s.profile.full_name);
    const email = await hitLimit(`creator:eventMail:${p.data.event_id}`, ORG_MAIL_LIMIT);
    await notifyOrg(r.org_id, `Nueva solicitud para ${r.title}`, `${name} quiere ir a «${r.title}»${p.data.message ? `: «${p.data.message}»` : "."} Acéptala o recházala desde tu panel.`, `${siteUrl()}${orgEventHref(p.data.event_id)}`, { kind: "event", email, wait: true });
  });
  refresh(p.data.event_id);
  return ok();
}

export async function withdrawFromEvent(input: { event_id: string }): Promise<ActionResult> {
  const s = await requireRole("creator");
  const p = z.object({ event_id: z.uuid() }).safeParse(input);
  if (!p.success) return fail("Datos no válidos. Recarga la página.");
  const { data, error } = await createAdminClient().rpc("event_withdraw", { p_creator: s.userId, p_event: p.data.event_id });
  if (error) return fail(toUserError(error, "withdrawFromEvent"));
  const r = data as { was_accepted: boolean; org_id: string; title: string };
  notifyLater("withdrawFromEvent", async () => {
    const name = await creatorDisplayName(s.userId, s.profile.full_name);
    await notifyOrg(
      r.org_id,
      r.was_accepted ? `${name} ya no va a ${r.title}` : `${name} ha retirado su solicitud`,
      r.was_accepted ? `${name} ha cancelado su plaza en «${r.title}»: queda una plaza libre para aceptar a otro creador.` : `${name} ha retirado su solicitud para «${r.title}».`,
      `${siteUrl()}${orgEventHref(p.data.event_id)}`,
      // Si ya estaba aceptado, la organización se entera también por email (puede dar la plaza a otro).
      { kind: "event", email: r.was_accepted, wait: true },
    );
  });
  refresh(p.data.event_id);
  return ok();
}
