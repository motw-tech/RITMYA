"use server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminEmails, contactNotificationMail, sendEmail } from "@/lib/email";

export interface ContactState {
  ok: boolean;
  error?: string;
}

const schema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  kind: z.enum(["creador", "artista", "sello", "marca", "otro"]).default("otro"),
  message: z.string().trim().min(10).max(3000),
  website: z.string().optional(),
  consent: z.string().optional(),
});

export async function sendContact(_prev: ContactState, formData: FormData): Promise<ContactState> {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: "Revisa los campos: nombre, email válido y un mensaje de al menos 10 caracteres." };
  const d = parsed.data;
  if (d.website) return { ok: true }; // bot
  if (!d.consent) return { ok: false, error: "Necesitamos tu consentimiento para responderte." };
  try {
    const admin = createAdminClient();
    const { error } = await admin.from("contact_messages").insert({ name: d.name, email: d.email, kind: d.kind, message: d.message });
    if (error) throw error;
    const admins = adminEmails();
    if (admins.length) await sendEmail(contactNotificationMail(admins, { name: d.name, email: d.email, kind: d.kind, message: d.message }));
    return { ok: true };
  } catch {
    return { ok: false, error: "No se ha podido enviar. Escríbenos a hola@viralizamos.es." };
  }
}
