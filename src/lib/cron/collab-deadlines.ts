import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDateTimeEs } from "@/lib/dates";
import { isCollabStage, STAGE_NOUN } from "@/lib/collab";
import { addCreatorNotice, pushCreatorNotice } from "@/lib/creator-notices";
import { mailDone, sendEmail, simpleMail } from "@/lib/email";
import { notifyOrg, userContact } from "@/lib/notify";
import { siteUrl } from "@/lib/env";
import { sendOnce } from "@/lib/cron/run";

/** Un aviso de plazo de una colaboración, tal como lo guarda collab_deadlines_tick_queued en la cola. */
export type CollabDeadline = { action: string; application_id: string; campaign_id: string; creator_id: string; org_id: string; stage: string; due_at: string };

/**
 * Bloque 6b, cada hora: plazos de las colaboraciones con pasos. collab_deadlines_tick_queued marca en la base de datos
 * (una sola vez cada cosa) los avisos de 4 h, los plazos vencidos y las colaboraciones que se cancelan solas, y guarda
 * cada aviso en cron_notice_queue en la misma transacción (B5 / LOG-05 de la auditoría del 21/12/2026). Los envía la
 * cola (drainCronNotices con notifyCollabDeadline): si falla un correo, se reintenta en la siguiente pasada.
 */
export async function collabDeadlines(): Promise<{ warned: number; expired: number; cancelled: number }> {
  const { data, error } = await createAdminClient().rpc("collab_deadlines_tick_queued");
  if (error) throw new Error(`collab_deadlines_tick_queued: ${error.message}`);
  const r = (data ?? {}) as { warned?: number; expired?: number; cancelled?: number };
  return { warned: Number(r.warned ?? 0), expired: Number(r.expired ?? 0), cancelled: Number(r.cancelled ?? 0) };
}

/**
 * Envía un aviso de plazo de la cola. Cada parte (aviso del panel y correo o push del creador; aviso del panel y correo
 * del artista) tiene su propia reserva con sendOnce: al reintentar, lo que ya salió no se repite. Devuelve true cuando
 * está todo hecho.
 */
export async function notifyCollabDeadline(r: CollabDeadline): Promise<boolean> {
  const admin = createAdminClient();
  const [{ data: camp }, { data: creator }, { data: app }] = await Promise.all([
    admin.from("campaigns").select("name").eq("id", r.campaign_id).maybeSingle(),
    admin.from("creators").select("display_name").eq("user_id", r.creator_id).maybeSingle(),
    admin.from("campaign_applications").select("stage_extended").eq("id", r.application_id).maybeSingle(),
  ]);
  const name = camp?.name ?? "la colaboración";
  const who = creator?.display_name || "El creador";
  // Ya se le dieron 24 h más en este paso: no se le vuelven a ofrecer (TXT-02 de la auditoría final).
  const extended = !!app?.stage_extended;
  const what = STAGE_NOUN[isCollabStage(r.stage) ? r.stage : "draft"];
  const due = formatDateTimeEs(r.due_at);

  let toCreator: { subject: string; text: string };
  let toOrg: { subject: string; text: string } | null = null;
  if (r.action === "warn") {
    toCreator = { subject: `Tu plazo acaba el ${due} · ${name}`, text: `Tienes hasta el ${due} para enviar ${what} de «${name}». Si se pasa el plazo, el artista puede cancelar la colaboración.` };
  } else if (r.action === "expire") {
    toCreator = { subject: `Se ha pasado el plazo · ${name}`, text: `No has enviado ${what} de «${name}» a tiempo. Envíalo cuanto antes: ${extended ? "el artista puede cancelar la colaboración" : "el artista decide si te da 24 h más o cancela la colaboración"}.` };
    toOrg = { subject: `${who} no ha enviado ${what} a tiempo · ${name}`, text: `${who} no ha enviado ${what} de «${name}» en su plazo. ${extended ? "Ya le diste 24 h más: puedes cancelar" : "Puedes darle 24 h más (una vez) o cancelar"}. Si no decides en 24 h (y no tienes ningún vídeo por revisar), se cancela sola: lo ya aprobado se mantiene y lo que no entregó vuelve a tu saldo libre.` };
  } else if (r.action === "cancel") {
    toCreator = { subject: `Colaboración cancelada · ${name}`, text: `La colaboración «${name}» se ha cancelado porque no se entregó ${what} a tiempo. Lo que ya estuviera aprobado se mantiene.` };
    toOrg = { subject: `Colaboración cancelada · ${name}`, text: `«${name}» se ha cancelado sola: ${who} no entregó ${what} y no hubo respuesta en 24 h. Lo ya aprobado se mantiene y lo que no entregó vuelve a tu saldo libre.` };
  } else return true;

  // Clave única de este aviso: el mismo paso puede volver a avisar con otro plazo (24 h más).
  const key = `collab:${r.action}:${r.application_id}:${r.stage}:${r.due_at}`;
  const creatorHref = `/app/creador/campanas/${r.campaign_id}`;
  const orgHref = `/app/artista/campanas/${r.campaign_id}`;
  const m = toCreator;

  const creatorPanel = await sendOnce(`${key}:creator-panel`, async () => {
    await addCreatorNotice(r.creator_id, { title: m.subject, body: m.text, href: creatorHref, kind: "collab" });
    return true;
  });
  const creatorMail = await sendOnce(`${key}:creator-mail`, async () => {
    const to = await userContact(r.creator_id);
    if (to.error) return false;
    if (!to.email) {
      await pushCreatorNotice(r.creator_id, { title: m.subject, body: m.text, href: creatorHref });
      return true;
    }
    return mailDone(await sendEmail(simpleMail(to.email, m.subject, m.text, { label: "Ver la colaboración", href: `${siteUrl()}${creatorHref}` }, "collab.step"), { creator_id: r.creator_id }));
  });
  if (!toOrg) return creatorPanel && creatorMail;
  const o = toOrg;
  const orgPanel = await sendOnce(`${key}:org-panel`, async () => {
    await notifyOrg(r.org_id, o.subject, o.text, orgHref, { kind: "collab", email: false });
    return true;
  });
  const orgMail = await sendOnce(`${key}:org-mail`, async () => {
    const n = await notifyOrg(r.org_id, o.subject, o.text, orgHref, { kind: "collab", panel: false, wait: true, onlyVideoReviewers: true });
    return n.failed === 0 && !n.errors.length;
  });
  return creatorPanel && creatorMail && orgPanel && orgMail;
}
