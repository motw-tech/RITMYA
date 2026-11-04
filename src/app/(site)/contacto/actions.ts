"use server";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { headers } from "next/headers";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminEmails, contactNotificationMail, sendEmail } from "@/lib/email";
import { getLegalVersion, getNav } from "@/lib/config";
import { CONTACT_LIMITS } from "./limits";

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

/** Ventana y máximos del límite de envíos (por IP truncada y por email). */
const WINDOW_MIN = 60;
const MAX_PER_IP = 3;
const MAX_PER_EMAIL = 3;
/** Tiempo mínimo entre que se empieza a rellenar el formulario y se envía (los bots lo envían al instante). */
const MIN_FILL_MS = 3000;
const MAX_TOKEN_AGE_MS = 6 * 3600 * 1000;
/** Plazo de conservación de los mensajes (documentado en la política de privacidad). */
const RETENTION_MONTHS = 12;

const secret = () => process.env.CONTACT_FORM_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "viralizamos-contacto";
const sign = (ts: string) => createHmac("sha256", secret()).update(`contacto:${ts}`).digest("base64url");

/** Token firmado con la hora a la que se empieza a rellenar el formulario (se pide al enfocar el primer campo). */
export async function contactToken(): Promise<string> {
  const ts = String(Date.now());
  return `${ts}.${sign(ts)}`;
}

function tokenAge(token: string | undefined): number | null {
  if (!token) return null;
  const [ts, mac] = token.split(".");
  if (!ts || !mac || !/^\d{13}$/.test(ts)) return null;
  const expected = Buffer.from(sign(ts));
  const got = Buffer.from(mac);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  return Date.now() - Number(ts);
}

/** IP del visitante truncada (/24 en IPv4, /48 en IPv6) y con hash: sirve para limitar sin guardar la IP. */
function ipHash(ip: string): string | null {
  const v = ip.trim();
  if (!v) return null;
  const truncated = v.includes(":") ? v.split(":").slice(0, 3).join(":") : v.split(".").slice(0, 3).join(".");
  return createHash("sha256").update(`${secret()}:${truncated}`).digest("hex").slice(0, 32);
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

  const age = tokenAge(d.token);
  if (age == null || age > MAX_TOKEN_AGE_MS) return { ok: false, error: `No hemos podido verificar el envío. Recarga la página e inténtalo de nuevo, o escríbenos a ${fallbackEmail}.`, fields };
  if (age < MIN_FILL_MS) return { ok: true }; // enviado en menos de 3 s: automatizado; se descarta sin avisar

  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0] || h.get("x-real-ip") || "";
  const ipKey = ipHash(ip);
  const admin = createAdminClient();
  const since = new Date(Date.now() - WINDOW_MIN * 60 * 1000).toISOString();
  try {
    const [byEmail, byIp] = await Promise.all([
      admin.from("contact_messages").select("id", { count: "exact", head: true }).eq("email", d.email).gte("created_at", since),
      ipKey ? admin.from("contact_messages").select("id", { count: "exact", head: true }).eq("ip_hash", ipKey).gte("created_at", since) : Promise.resolve({ count: 0 }),
    ]);
    if ((byEmail.count ?? 0) >= MAX_PER_EMAIL || (byIp.count ?? 0) >= MAX_PER_IP) {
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

  // Aviso a los admins y limpieza de mensajes antiguos, después de responder (el usuario no espera a Resend).
  after(async () => {
    const admins = adminEmails();
    if (admins.length) await sendEmail(contactNotificationMail(admins, { name: d.name, email: d.email, kind: d.kind, message: d.message }));
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - RETENTION_MONTHS);
    const { error } = await admin.from("contact_messages").delete().lt("created_at", cutoff.toISOString());
    if (error) console.error("[contacto] no se pudieron borrar mensajes antiguos:", error.message);
  });
  return { ok: true };
}
