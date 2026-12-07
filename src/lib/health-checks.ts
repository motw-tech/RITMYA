import "server-only";
/**
 * Comprobaciones de configuración sin llamadas externas (#313): tareas programadas, pasarela de pago y remesas
 * SEPA. Sin acceso a la base de datos (las usa systemHealth y los tests), pero solo en el servidor: leen los nombres de
 * las claves de la pasarela (A11 de la auditoría de Joan).
 */
import { adyenConfig } from "@/lib/payments/adyen";
import { redsysConfig } from "@/lib/payments/redsys";
import { isValidIban, sepaDebtorFromEnv } from "@/lib/payments/sepa";
import { CRON_STATE_LABEL, CRON_TASKS, cronProblem, type CronState } from "@/lib/cron/state";

/** Etiqueta del aviso de las tareas programadas (la Bandeja lo resume porque ya tienen su tarjeta, #433). */
export const CRON_HEALTH_LABEL = "Ejecución de las tareas programadas";

export interface HealthItem {
  ok: boolean;
  label: string;
  detail: string;
}

type Env = Record<string, string | undefined>;

/** CRON_SECRET: sin él Vercel Cron recibe 401 y no se mide nada, no se reparten premios ni se concilia. */
export function cronSecretCheck(env: Env = process.env): HealthItem {
  const secret = env.CRON_SECRET?.trim();
  if (!secret) return { ok: false, label: "Tareas programadas", detail: "Falta CRON_SECRET: Vercel Cron recibe 401 y no se miden views, no se reparten premios ni se concilian saldos." };
  if (secret.length < 16) return { ok: false, label: "Tareas programadas", detail: "CRON_SECRET es demasiado corto (mínimo 16 caracteres): cámbialo por uno largo y aleatorio." };
  return { ok: true, label: "Tareas programadas", detail: "CRON_SECRET configurado." };
}

/** Pasarela: PAYMENT_PROVIDER con claves incompletas desactiva la recarga en silencio. */
export function paymentCheck(env: Env = process.env): HealthItem {
  const p = env.PAYMENT_PROVIDER?.trim().toLowerCase();
  const label = "Pasarela de pago";
  if (!p) return { ok: true, label, detail: "Sin PAYMENT_PROVIDER: los ingresos los registra el admin a mano." };
  if (p === "redsys") {
    if (!redsysConfig(env)) return { ok: false, label, detail: "PAYMENT_PROVIDER=redsys pero faltan REDSYS_MERCHANT_CODE o REDSYS_SECRET_KEY: el botón de recarga no aparece." };
    // En producción, un TPV en pruebas cobraría contra el entorno de test con las claves reales: todo pago fallaría.
    if (env.VERCEL_ENV === "production" && env.REDSYS_ENV !== "production") return { ok: false, label, detail: "Redsys está en modo pruebas en producción: pon REDSYS_ENV=production (o quita PAYMENT_PROVIDER mientras no se use)." };
    return { ok: true, label, detail: `Redsys (${env.REDSYS_ENV === "production" ? "producción" : "pruebas"}).` };
  }
  if (p === "adyen") {
    if (!adyenConfig(env)) return { ok: false, label, detail: "PAYMENT_PROVIDER=adyen pero faltan ADYEN_API_KEY, ADYEN_MERCHANT_ACCOUNT o ADYEN_HMAC_KEY (o ADYEN_LIVE_PREFIX en live): el botón de recarga no aparece." };
    if (env.VERCEL_ENV === "production" && env.ADYEN_ENV !== "live") return { ok: false, label, detail: "Adyen está en modo pruebas en producción: pon ADYEN_ENV=live y ADYEN_LIVE_PREFIX (o quita PAYMENT_PROVIDER mientras no se use)." };
    const user = !!env.ADYEN_WEBHOOK_USERNAME?.trim(); const pass = !!env.ADYEN_WEBHOOK_PASSWORD?.trim();
    if (user !== pass) return { ok: false, label, detail: "Adyen: falta ADYEN_WEBHOOK_USERNAME o ADYEN_WEBHOOK_PASSWORD (están las dos o ninguna): el webhook rechaza todas las notificaciones." };
    const basic = user && pass;
    return { ok: true, label, detail: `Adyen (${env.ADYEN_ENV === "live" ? "live" : "pruebas"})${basic ? "" : ", webhook sin Basic Auth (solo HMAC)"}.` };
  }
  return { ok: false, label, detail: `PAYMENT_PROVIDER=${p} no es válido (redsys o adyen).` };
}

/** Remesas SEPA: cuenta de Ritmya que paga a los creadores. */
export function sepaCheck(env: Env = process.env): HealthItem {
  const label = "Remesas SEPA";
  const d = sepaDebtorFromEnv(env);
  if (!d) {
    const partial = !!(env.SEPA_DEBTOR_NAME?.trim() || env.SEPA_DEBTOR_IBAN?.trim());
    return partial
      ? { ok: false, label, detail: "Faltan SEPA_DEBTOR_NAME o SEPA_DEBTOR_IBAN: no se pueden generar remesas." }
      : { ok: true, label, detail: "Sin configurar: los cobros se pagan uno a uno (transferencia o Adyen)." };
  }
  if (!isValidIban(d.iban)) return { ok: false, label, detail: "SEPA_DEBTOR_IBAN no es un IBAN válido: el banco rechazará la remesa." };
  return { ok: true, label, detail: `Cuenta pagadora configurada (${d.name}).` };
}

/** Resumen de la última ejecución de cada tarea programada (ok si todas van bien). */
export function cronRunsCheck(states: { job: string; label: string; state: CronState; detail: string }[]): HealthItem {
  const bad = states.filter((s) => cronProblem(s.state));
  if (!bad.length) return { ok: true, label: CRON_HEALTH_LABEL, detail: `Las ${CRON_TASKS.length} tareas diarias van al día.` };
  return {
    ok: false,
    label: CRON_HEALTH_LABEL,
    detail: bad.map((s) => `${s.label}: ${CRON_STATE_LABEL[s.state].toLowerCase()}${s.detail ? ` (${s.detail})` : ""}`).join(" · "),
  };
}

/** Aviso legal: sin nombre o NIF del titular, /legal muestra «Datos del titular pendientes de completar». */
export function legalHolderCheck(legal: { holder_name?: string | null; holder_nif?: string | null }): HealthItem {
  const label = "Datos del titular (aviso legal)";
  const missing = [!legal.holder_name?.trim() && "nombre o razón social", !legal.holder_nif?.trim() && "NIF"].filter(Boolean);
  if (missing.length) return { ok: false, label, detail: `Faltan los datos del titular (${missing.join(" y ")}): complétalos en Admin → Web → Legal.` };
  return { ok: true, label, detail: "Titular y NIF completos." };
}
