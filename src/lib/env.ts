import { z } from "zod";

/**
 * Variables de entorno: una sola definición, validada.
 * - `siteUrl()` es la única fuente de la URL pública (correos, enlaces de Auth, referidos…).
 * - `serverEnv()` valida las variables del servidor y falla con un mensaje claro si falta una obligatoria
 *   (se llama al arrancar desde instrumentation.ts).
 */

/** URL pública sin barra final: NEXT_PUBLIC_SITE_URL → dominio de producción de Vercel → URL de la preview → localhost. */
export function siteUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  // Solo si es una URL http(s) válida: un valor mal puesto no debe acabar en enlaces de correos ni en el canonical.
  if (explicit && /^https?:\/\/[^\s/]+(\/[^\s]*)?$/i.test(explicit)) return explicit.replace(/\/+$/, "");
  if (process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  if (process.env.NEXT_PUBLIC_VERCEL_URL) return `https://${process.env.NEXT_PUBLIC_VERCEL_URL}`;
  return "http://localhost:3000";
}

/** Una variable vacía (`FOO=` en .env o en Vercel) cuenta como no puesta: no debe tumbar el arranque. */
const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const optional = z.preprocess(blankToUndefined, z.string().trim().min(1).optional());

const serverSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url("NEXT_PUBLIC_SUPABASE_URL debe ser la URL del proyecto de Supabase"),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1, "Falta NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1, "Falta SUPABASE_SERVICE_ROLE_KEY"),
  NEXT_PUBLIC_SITE_URL: z.preprocess(blankToUndefined, z.string().trim().url().optional()),
  ADMIN_EMAILS: optional,
  // Firma de las cookies del modo «ver como» y de recuperación; si falta se usa la service role key.
  VIEW_AS_SECRET: z.string().trim().min(16, "VIEW_AS_SECRET debe tener al menos 16 caracteres (mejor 32 o más, aleatorios)").optional().or(z.literal("")),
  // Firma de los formularios de contacto (anti-spam); si falta se usa la service role key.
  CONTACT_FORM_SECRET: z.string().trim().min(16, "CONTACT_FORM_SECRET debe tener al menos 16 caracteres (mejor 32 o más, aleatorios)").optional().or(z.literal("")),
  // true = todos los admins con verificación en dos pasos.
  REQUIRE_ADMIN_MFA: z.enum(["true", "false"]).optional().or(z.literal("")),
  RESEND_API_KEY: optional,
  EMAIL_FROM: optional,
  // Chartex (TikTok: perfiles, verificación de enlaces y views diarias): App ID y App Token del API Dashboard.
  CHARTEX_APP_ID: optional,
  CHARTEX_APP_TOKEN: optional,
  APIFY_TOKEN: optional,
  APIFY_TIKTOK_ACTOR: optional,
  APIFY_INSTAGRAM_ACTOR: optional,
  APIFY_YOUTUBE_ACTOR: optional,
  // Vídeos publicados (verificación y views): actores de Apify para un vídeo concreto.
  APIFY_TIKTOK_VIDEO_ACTOR: optional,
  APIFY_INSTAGRAM_VIDEO_ACTOR: optional,
  APIFY_YOUTUBE_VIDEO_ACTOR: optional,
  // Tareas programadas (/api/cron/*): Vercel Cron manda `Authorization: Bearer <CRON_SECRET>`.
  CRON_SECRET: optional,
  // Sign in with Apple: clave .p8 (contenido) para revocar tokens al borrar una cuenta; los IDs tienen valor por defecto.
  APPLE_PRIVATE_KEY: optional,
  APPLE_TEAM_ID: optional,
  APPLE_KEY_ID: optional,
  APPLE_SERVICES_ID: optional,
  // Notificaciones push de la app de iOS (src/lib/push): clave .p8 de APNs (contenido) y su Key ID. Sin ellas no se
  // manda ningún push. Equipo (APNS_TEAM_ID, si no APPLE_TEAM_ID) y bundle (APNS_BUNDLE_ID) tienen valor por defecto.
  APNS_PRIVATE_KEY: optional,
  APNS_KEY_ID: optional,
  APNS_TEAM_ID: optional,
  APNS_BUNDLE_ID: optional,
  // Secreto con el que la base de datos llama a /api/push/avisos (el mismo que en private.push_webhook).
  PUSH_WEBHOOK_SECRET: z.string().trim().min(32, "PUSH_WEBHOOK_SECRET debe tener al menos 32 caracteres aleatorios").optional().or(z.literal("")),
  // Pasarela de pago para recargar saldo (#49): redsys | adyen. Sin ella, ingresos a mano como hasta ahora.
  PAYMENT_PROVIDER: z.enum(["redsys", "adyen"]).optional().or(z.literal("")),
  REDSYS_MERCHANT_CODE: optional,
  REDSYS_TERMINAL: optional,
  REDSYS_SECRET_KEY: optional,
  REDSYS_ENV: z.enum(["test", "production"]).optional().or(z.literal("")),
  ADYEN_API_KEY: optional,
  ADYEN_MERCHANT_ACCOUNT: optional,
  ADYEN_HMAC_KEY: optional,
  ADYEN_ENV: z.enum(["test", "live"]).optional().or(z.literal("")),
  ADYEN_LIVE_PREFIX: optional,
  ADYEN_WEBHOOK_USERNAME: optional,
  ADYEN_WEBHOOK_PASSWORD: optional,
  ADYEN_TRANSFERS_API_KEY: optional,
  ADYEN_BALANCE_ACCOUNT_ID: optional,
  // Remesas SEPA de cobros a creadores (#56): cuenta de Ritmya que paga.
  SEPA_DEBTOR_NAME: optional,
  SEPA_DEBTOR_IBAN: optional,
  SEPA_DEBTOR_BIC: optional,
  SEPA_INITIATING_PARTY_ID: optional,
});

export type ServerEnv = z.infer<typeof serverSchema>;

let cached: ServerEnv | null = null;

/** Variables del servidor validadas. Lanza un error con la lista de lo que falta. */
export function serverEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = serverSchema.safeParse(process.env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `· ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Configuración incompleta (revisa .env.local o las variables de Vercel):\n${lines}`);
  }
  if (process.env.NODE_ENV === "production" && !parsed.data.NEXT_PUBLIC_SITE_URL && !process.env.VERCEL_URL) {
    console.warn("[ritmya] Falta NEXT_PUBLIC_SITE_URL: los enlaces de los correos usarán " + siteUrl());
  }
  cached = parsed.data;
  return cached;
}

/** URL y clave pública de Supabase (también en el navegador: Next inyecta las NEXT_PUBLIC_* en el build). */
export function supabasePublicEnv(): { url: string; anonKey: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error("Faltan NEXT_PUBLIC_SUPABASE_URL o NEXT_PUBLIC_SUPABASE_ANON_KEY.");
  return { url, anonKey };
}
