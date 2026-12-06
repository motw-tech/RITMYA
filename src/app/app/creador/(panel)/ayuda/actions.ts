"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminRecipients, contactNotificationMail, sendEmail } from "@/lib/email";
import { allowed, notifyLater, toUserError } from "@/lib/creator/server";
import { fail, ok, type ActionResult } from "@/lib/creator/result";

/**
 * Mensaje al equipo desde Ayuda: máximo 5 por hora y aviso por correo en segundo plano (#101). Queda a su nombre
 * (user_id, C14 de la auditoría de Joan) para que vea sus incidencias y lo que le responde Ritmya.
 */
export async function sendHelpMessage(input: { subject: string; message: string }): Promise<ActionResult> {
  const s = await requireRole("creator");
  const p = z
    .object({
      subject: z.string().trim().min(3, "Elige un tema.").max(120),
      message: z.string().trim().min(10, "Cuéntanos un poco más (al menos 10 caracteres).").max(3000, "El mensaje admite 3.000 caracteres."),
    })
    .safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Revisa el mensaje.", String(p.error.issues[0]?.path?.[0] ?? ""));
  if (!(await allowed("help", s.userId))) return fail("Has enviado varios mensajes en la última hora. Te respondemos en cuanto podamos; si es urgente, escríbenos por email.");
  const name = s.profile.full_name ?? s.email;
  const { error } = await createAdminClient().from("contact_messages").insert({ name, email: s.email, kind: `panel: ${p.data.subject}`, message: p.data.message, user_id: s.userId });
  if (error) return fail(toUserError(error, "sendHelpMessage"));
  notifyLater("sendHelpMessage", async () => {
    const admins = await adminRecipients();
    if (admins.length) await sendEmail(contactNotificationMail(admins, { name, email: s.email, kind: p.data.subject, message: p.data.message }));
  });
  revalidatePath("/app/creador/ayuda");
  return ok();
}
