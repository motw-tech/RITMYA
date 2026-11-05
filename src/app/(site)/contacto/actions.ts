"use server";
import { after } from "next/server";
import { headers } from "next/headers";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminRecipients, contactNotificationMail, sendEmail, simpleMail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { getLegalVersion, getNav } from "@/lib/config";
import { CONTACT_LIMITS } from "./limits";
import { CONTACT_WINDOW_MIN, contactIpHash, contactTokenAge, overContactLimit, signContactToken, tokenVerdict } from "@/lib/contact-guard";

export interface ContactFields {
  name: string;
  email: string;
  kind: string;
  message: string;
}

export interface ContactState {
  ok: boolean;
  error?: string;
  /** Errores por campo (para aria-invalid y el mensaje junto a cada campo). */
  fieldErrors?: Partial<Record<keyof ContactFields | "consent", string>>;
  /** Lo que se envió: el formulario lo vuelve a mostrar tras un error en vez de vaciarse. */
  fields?: ContactFields;
}


const schema = z.object({
  name: z.string().trim().min(CONTACT_LIMITS.name[0], "Escribe tu nombre (al menos 2 caracteres).").max(CONTACT_LIMITS.name[1], "El nombre es demasiado largo."),
  email: z.string().trim().toLowerCase().pipe(z.email("Escribe un email válido.").max(CONTACT_LIMITS.email[1], "El email es demasiado largo.")),
  kind: z.enum(["creador", "artista", "sello", "marca", "otro"]).catch("otro"),
  message: z.string().trim().min(CONTACT_LIMITS.message[0], "El mensaje necesita al menos 10 caracteres.").max(CONTACT_LIMITS.message[1], "El mensaje admite 3.000 caracteres."),
  website: z.string().optional(),
  consent: z.string().optional(),
  token: z.string().optional(),
});

/** Plazo de conservación de los mensajes (documentado en la política de privacidad). */
const RETENTION_MONTHS = 12;

const secret = () => process.env.CONTACT_FORM_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "viralizamos-contacto";

/** Token firmado con la hora a la que se empieza a rellenar el formulario (se pide al enfocar el primer campo). */
export async function contactToken(): Promise<string> {
  return signContactToken(secret());
}

export async function sendContact(_prev: ContactState, formData: FormData): Promise<ContactState> {
  const raw = Object.fromEntries(formData) as Record<string, string>;
  const fields: ContactFields = { name: String(raw.name ?? "").slice(0, 200), email: String(raw.email ?? "").slice(0, 200), kind: String(raw.kind ?? "otro"), message: String(raw.message ?? "").slice(0, 3100) };
  const [nav, legalVersion] = await Promise.all([getNav(), getLegalVersion()]);
  const fallbackEmail = nav.footer_email || "nuestro email";

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: ContactState["fieldErrors"] = {};
    for (const i of parsed.error.issues) {
      const k = i.path[0] as keyof ContactFields;
      if (k && !fieldErrors[k]) fieldErrors[k] = i.message;
    }
    return { ok: false, error: "Revisa los campos marcados.", fieldErrors, fields };
  }
  const d = parsed.data;
  if (d.website) return { ok: true }; // honeypot: un bot lo ha rellenado; respondemos como si nada
  if (!d.consent) return { ok: false, error: "Necesitamos tu consentimiento para responderte.", fieldErrors: { consent: "Marca la casilla para poder responderte." }, fields };

  const verdict = tokenVerdict(contactTokenAge(secret(), d.token));
  if (verdict === "invalid") return { ok: false, error: `No hemos podido verificar el envío. Recarga la página e inténtalo de nuevo, o escríbenos a ${fallbackEmail}.`, fields };
  if (verdict === "bot") return { ok: true }; // enviado en menos de 3 s: automatizado; se descarta sin avisar

  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0] || h.get("x-real-ip") || "";
  const ipKey = contactIpHash(secret(), ip);
  const admin = createAdminClient();
  const since = new Date(Date.now() - CONTACT_WINDOW_MIN * 60 * 1000).toISOString();
  try {
    const [byEmail, byIp] = await Promise.all([
      admin.from("contact_messages").select("id", { count: "exact", head: true }).eq("email", d.email).gte("created_at", since),
      ipKey ? admin.from("contact_messages").select("id", { count: "exact", head: true }).eq("ip_hash", ipKey).gte("created_at", since) : Promise.resolve({ count: 0 }),
    ]);
    if (overContactLimit(byEmail.count ?? 0, byIp.count ?? 0)) {
      return { ok: false, error: `Has enviado varios mensajes seguidos. Espera un rato o escríbenos a ${fallbackEmail}.`, fields };
    }
    const { error } = await admin.from("contact_messages").insert({
      name: d.name,
      email: d.email,
      kind: d.kind,
      message: d.message,
      consent_at: new Date().toISOString(),
      privacy_version: legalVersion,
      ip_hash: ipKey,
      user_agent: (h.get("user-agent") ?? "").slice(0, 300) || null,
    });
    if (error) throw error;
  } catch (e) {
    console.error("[contacto] no se pudo guardar el mensaje:", e);
    return { ok: false, error: `No se ha podido enviar. Escríbenos a ${fallbackEmail}.`, fields };
  }

  // Acuse de recibo, aviso a los admins y limpieza de mensajes antiguos, después de responder (el usuario no espera a
  // Resend). El acuse va con texto fijo (sin el nombre ni el mensaje) y está cubierto por el límite de arriba.
  after(async () => {
    await sendEmail(simpleMail(d.email, "Hemos recibido tu mensaje", "Gracias por escribir a Viralizamos. Hemos recibido tu mensaje y te responderemos a este email lo antes posible. Si no has sido tú, ignora este correo.", { label: "Ir a Viralizamos", href: siteUrl() }, "contact.ack"));
    const admins = await adminRecipients();
    if (admins.length) await sendEmail(contactNotificationMail(admins, { name: d.name, email: d.email, kind: d.kind, message: d.message }));
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - RETENTION_MONTHS);
    const { error } = await admin.from("contact_messages").delete().lt("created_at", cutoff.toISOString());
    if (error) console.error("[contacto] no se pudieron borrar mensajes antiguos:", error.message);
  });
  return { ok: true };
}
