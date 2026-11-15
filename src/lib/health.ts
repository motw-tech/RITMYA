import "server-only";
import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getEnabledProviders } from "@/lib/auth-settings";
import { siteUrl } from "@/lib/env";
import { emailFromStatus } from "@/lib/email";
import { CRON_HEALTH_LABEL, cronRunsCheck, cronSecretCheck, legalHolderCheck, paymentCheck, sepaCheck, type HealthItem } from "@/lib/health-checks";
import { getLegal } from "@/lib/config";
import { cronStatus } from "@/lib/cron/status";

export type { HealthItem } from "@/lib/health-checks";

/** Etiqueta de caché: el botón «Volver a comprobar» de la bandeja la invalida. */
export const HEALTH_TAG = "system-health";

/** Rol que declara una clave de Supabase: "service_role" (correcta para el servidor), "anon" (pública) o desconocido. */
function keyRole(key: string | undefined): string {
  if (!key) return "falta";
  if (key.startsWith("sb_secret_")) return "service_role";
  if (key.startsWith("sb_publishable_")) return "publishable";
  try {
    const payload = JSON.parse(Buffer.from(key.split(".")[1] ?? "", "base64url").toString("utf8")) as { role?: string };
    return payload.role ?? "desconocido";
  } catch {
    return "desconocido";
  }
}

const hostOf = (u: string | undefined) => {
  try {
    return u ? new URL(u.startsWith("http") ? u : `https://${u}`).hostname.toLowerCase() : null;
  } catch {
    return null;
  }
};

/** ¿Está verificado en Resend el dominio del remitente? null = no se pudo comprobar (#173). */
async function resendDomainVerified(fromAddress: string): Promise<{ verified: boolean | null; detail?: string }> {
  const key = process.env.RESEND_API_KEY;
  const domain = /@([^\s@>]+)/.exec(fromAddress)?.[1]?.toLowerCase();
  if (!key || !domain) return { verified: null };
  try {
    const res = await fetch("https://api.resend.com/domains", { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(5000) });
    // Las claves de solo envío no pueden listar dominios: no es un fallo de configuración.
    if (res.status === 401 || res.status === 403) return { verified: null };
    if (!res.ok) return { verified: null };
    const json = (await res.json()) as { data?: { name: string; status: string }[] };
    const d = (json.data ?? []).find((x) => x.name.toLowerCase() === domain);
    if (!d) return { verified: false, detail: `El dominio ${domain} no está dado de alta en Resend.` };
    return d.status === "verified" ? { verified: true } : { verified: false, detail: `El dominio ${domain} está en Resend pero sin verificar (${d.status}).` };
  } catch {
    return { verified: null };
  }
}

async function computeHealth(): Promise<HealthItem[]> {
  const items: HealthItem[] = [];

  const role = keyRole(process.env.SUPABASE_SERVICE_ROLE_KEY);
  let serviceOk = role === "service_role";
  let detail = serviceOk ? "Clave de servicio correcta." : role === "anon" || role === "publishable" ? `La variable SUPABASE_SERVICE_ROLE_KEY contiene la clave pública (${role}), no la de servicio.` : role === "falta" ? "Falta SUPABASE_SERVICE_ROLE_KEY en Vercel." : "La clave no tiene el formato esperado.";
  if (serviceOk) {
    try {
      const { error } = await createAdminClient().auth.admin.listUsers({ perPage: 1 });
      if (error) {
        serviceOk = false;
        detail = `Supabase rechaza la clave: ${error.message}`;
      }
    } catch (e) {
      serviceOk = false;
      detail = `No se pudo comprobar: ${e instanceof Error ? e.message : "error"}`;
    }
  }
  items.push({ ok: serviceOk, label: "Clave de servicio de Supabase", detail: serviceOk ? detail : `${detail} Sin ella fallan el onboarding de creadores, las listas del admin y las altas manuales. Supabase → Project Settings → API → “service_role” (secret).` });

  // URL pública: una sola fuente (siteUrl() de env.ts). Avisa si falta o si no coincide con el dominio de producción.
  const site = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const prodHost = process.env.VERCEL_ENV === "production" ? hostOf(process.env.VERCEL_PROJECT_PRODUCTION_URL) : null;
  const siteHost = hostOf(site);
  const siteOk = !!site && site.startsWith("https://") && (!prodHost || !siteHost || prodHost === siteHost || prodHost.endsWith(".vercel.app"));
  items.push({
    ok: siteOk,
    label: "URL pública del sitio",
    detail: !site
      ? `Falta NEXT_PUBLIC_SITE_URL: los enlaces de los correos y de acceso usan ${siteUrl()}.`
      : !site.startsWith("https://")
        ? `NEXT_PUBLIC_SITE_URL no usa https (${site}).`
        : siteOk
          ? site
          : `NEXT_PUBLIC_SITE_URL (${site}) no coincide con el dominio de producción de Vercel (${prodHost}).`,
  });

  const admins = (process.env.ADMIN_EMAILS || "").split(",").map((s) => s.trim()).filter(Boolean);
  items.push({ ok: admins.length > 0, label: "Emails de administración", detail: admins.length ? admins.join(", ") : "Falta ADMIN_EMAILS: nadie recibe los avisos de contacto." });

  // Correos: hace falta la clave y un remitente de un dominio propio verificado (#173).
  const resend = !!process.env.RESEND_API_KEY;
  const fromStatus = emailFromStatus();
  let mailOk = resend && fromStatus.ok;
  let mailDetail = !resend ? "Falta RESEND_API_KEY: no se envían correos de aprobación ni avisos." : fromStatus.detail;
  if (mailOk) {
    const d = await resendDomainVerified(fromStatus.from);
    if (d.verified === false) {
      mailOk = false;
      mailDetail = `${fromStatus.detail}. ${d.detail} Los correos fallarán hasta que se verifique.`;
    } else if (d.verified) mailDetail = `${fromStatus.detail} (dominio verificado en Resend).`;
  }
  items.push({ ok: mailOk, label: "Correos (Resend)", detail: mailDetail });

  const enabled = await getEnabledProviders();
  items.push({ ok: !!enabled && enabled.size > 0, label: "Acceso con redes (Supabase)", detail: enabled ? (enabled.size ? `Activados: ${Array.from(enabled).join(", ")}` : "Ningún proveedor activado en Supabase → Authentication → Providers.") : "No se pudo consultar Supabase." });

  // TikTok se lee con Chartex (las dos claves); Instagram y YouTube, con Apify.
  const missingChartex = [!process.env.CHARTEX_APP_ID?.trim() && "CHARTEX_APP_ID", !process.env.CHARTEX_APP_TOKEN?.trim() && "CHARTEX_APP_TOKEN"].filter(Boolean);
  items.push({ ok: missingChartex.length === 0, label: "Lectura automática de TikTok (Chartex)", detail: missingChartex.length ? `Falta ${missingChartex.join(" y ")}: no se leen perfiles de TikTok, sus enlaces se revisan a mano y no se miden sus views.` : "Configurado." });
  items.push({ ok: !!process.env.APIFY_TOKEN, label: "Lectura automática de Instagram y YouTube (Apify)", detail: process.env.APIFY_TOKEN ? "Configurado." : "Sin APIFY_TOKEN: Instagram y YouTube se revisan a mano y no se miden sus views." });

  // Tareas programadas, pasarela y remesas (#313).
  items.push(cronSecretCheck(), paymentCheck(), sepaCheck());
  try {
    items.push(cronRunsCheck(await cronStatus()));
  } catch (e) {
    items.push({ ok: false, label: CRON_HEALTH_LABEL, detail: `No se pudo leer cron_runs: ${e instanceof Error ? e.message : "error"}` });
  }

  // Aviso legal sin titular (lo publicado).
  try {
    items.push(legalHolderCheck(await getLegal()));
  } catch (e) {
    items.push({ ok: false, label: "Datos del titular (aviso legal)", detail: `No se pudo leer: ${e instanceof Error ? e.message : "error"}` });
  }

  return items;
}

/**
 * Comprobaciones de configuración que el admin puede ver de un vistazo. Se cachean 5 minutos (#189): la bandeja
 * no llama a Supabase Auth ni a Resend en cada carga.
 */
export const systemHealth = unstable_cache(computeHealth, ["system-health:v2"], { revalidate: 300, tags: [HEALTH_TAG] });
