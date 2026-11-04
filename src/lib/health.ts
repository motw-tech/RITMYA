import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getEnabledProviders } from "@/lib/auth-settings";
import { siteUrl } from "@/lib/env";

export interface HealthItem {
  ok: boolean;
  label: string;
  detail: string;
}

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

/** Comprobaciones de configuración que el admin puede ver de un vistazo. */
export async function systemHealth(): Promise<HealthItem[]> {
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

  const site = process.env.NEXT_PUBLIC_SITE_URL;
  items.push({ ok: !!site && site.startsWith("https://"), label: "URL pública del sitio", detail: site ? site : `Falta NEXT_PUBLIC_SITE_URL: los enlaces de los correos y de acceso usan ${siteUrl()} (la URL de Vercel si existe; si no, localhost).` });

  const admins = (process.env.ADMIN_EMAILS || "").split(",").map((s) => s.trim()).filter(Boolean);
  items.push({ ok: admins.length > 0, label: "Emails de administración", detail: admins.length ? admins.join(", ") : "Falta ADMIN_EMAILS: nadie recibe los avisos de contacto." });

  const resend = !!process.env.RESEND_API_KEY;
  items.push({ ok: resend, label: "Correos (Resend)", detail: resend ? `Configurado. Remitente: ${process.env.EMAIL_FROM || "onboarding@resend.dev (pruebas)"}` : "Falta RESEND_API_KEY: no se envían correos de aprobación ni avisos." });

  const enabled = await getEnabledProviders();
  items.push({ ok: !!enabled && enabled.size > 0, label: "Acceso con redes (Supabase)", detail: enabled ? (enabled.size ? `Activados: ${Array.from(enabled).join(", ")}` : "Ningún proveedor activado en Supabase → Authentication → Providers.") : "No se pudo consultar Supabase." });

  items.push({ ok: !!process.env.APIFY_TOKEN, label: "Lectura automática de perfiles (Apify)", detail: process.env.APIFY_TOKEN ? "Configurado." : "Sin APIFY_TOKEN: los creadores introducen sus cifras a mano (previsto para más adelante)." });

  return items;
}
