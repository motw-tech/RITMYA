import { addCreatorNotice, pushCreatorNotice } from "@/lib/creator-notices";
import { sendEmail, simpleMail } from "@/lib/email";
import { notifyOrg, userContact } from "@/lib/notify";
import { siteUrl } from "@/lib/env";
import { reportError } from "@/lib/db";

/**
 * Avisos de las colaboraciones con pasos (bloque 6b): al creador, en su panel (Avisos), por email y, si no tiene email,
 * con una notificación del móvil; al artista, a quienes revisan vídeos en su equipo.
 */
export async function tellCollabCreator(creatorId: string, subject: string, text: string, campaignId: string): Promise<void> {
  const href = `/app/creador/campanas/${campaignId}`;
  try {
    await addCreatorNotice(creatorId, { title: subject, body: text, href, kind: "collab" });
    const to = await userContact(creatorId);
    if (to.email) await sendEmail(simpleMail(to.email, subject, text, { label: "Ver la colaboración", href: `${siteUrl()}${href}` }, "collab.step"), { creator_id: creatorId });
    else await pushCreatorNotice(creatorId, { title: subject, body: text, href });
  } catch (e) {
    reportError("tellCollabCreator", e, { creatorId, campaignId });
  }
}

export async function tellCollabOrg(orgId: string, subject: string, text: string, campaignId: string): Promise<void> {
  try {
    await notifyOrg(orgId, subject, text, `/app/artista/campanas/${campaignId}`, { kind: "collab", onlyVideoReviewers: true });
  } catch (e) {
    reportError("tellCollabOrg", e, { orgId, campaignId });
  }
}
