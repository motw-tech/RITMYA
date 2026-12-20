"use server";
import { updateTag } from "next/cache";
import { requireRole } from "@/lib/auth";
import { PANEL_TAG } from "@/lib/config";
import { DEFAULT_PANEL, PANEL_TEXT_VERSION } from "@/lib/panel-content";
import { saveConfig } from "@/lib/config-write";
import { permissionError } from "@/lib/admin-permissions";
import { invalid, optionalHttpUrl, whatsappNumber, z } from "@/lib/validation";
import type { ActionState } from "@/lib/action-state";

const LABELS: Record<string, string> = {
  community_url: "Enlace de la comunidad",
  extra_url: "Enlace del 2º bloque",
  support_email: "Email de soporte",
  support_whatsapp: "WhatsApp de soporte",
  onboarding_video_url: "Vídeo explicativo del alta",
  payout_min_eur: "Mínimo para pedir cobro",
  ranking_prizes: "Premios del ranking",
  help_rules: "Normas",
  help_faq: "Preguntas frecuentes",
  help_guides: "Guías",
};

const schema = z.object({
  community_label: z.string().trim().max(60),
  community_url: optionalHttpUrl(),
  community_kicker: z.string().trim().max(30),
  extra_label: z.string().trim().max(60),
  extra_url: optionalHttpUrl(),
  extra_kicker: z.string().trim().max(30),
  support_email: z.union([z.literal(""), z.string().trim().email("El email de soporte no es válido.")]),
  // Solo dígitos con prefijo del país: el enlace wa.me no puede quedar roto (#262).
  support_whatsapp: whatsappNumber,
  onboarding_video_url: optionalHttpUrl(),
  // Euros enteros, al menos 1: un mínimo de 0 € dejaría pedir cobros de cualquier importe (#167).
  payout_min_eur: z.number("Escribe el mínimo en euros.").int("El mínimo para pedir cobro va en euros enteros.").min(1, "El mínimo para pedir cobro tiene que ser de al menos 1 €.").max(10000),
  payout_days: z.string().trim().max(120),
  payout_note: z.string().trim().max(600),
  invoice_note: z.string().trim().max(600),
  stats_instructions: z.string().trim().max(800),
  // Sin huecos: el panel del creador enseña los premios en orden (1º, 2º, 3º); un 2º sin 1º saldría como 1º.
  ranking_prizes: z
    .array(z.string().trim().max(200))
    .max(3)
    .transform((xs) => {
      const last = xs.findLastIndex((x) => x !== "");
      return xs.slice(0, last + 1);
    })
    .refine((xs) => xs.every((x) => x !== ""), { message: "Rellena los premios en orden: no puede haber un premio vacío antes de otro escrito." }),
  help_rules: z.array(z.string().trim().min(1, "Norma vacía: escríbela o quítala.").max(300)).max(20),
  help_faq: z.array(z.object({ category: z.string().trim().min(1, "Falta la categoría.").max(40), q: z.string().trim().min(1, "Falta la pregunta.").max(200), a: z.string().trim().min(1, "Falta la respuesta.").max(1500) })).max(60),
  help_guides: z.array(z.object({ section: z.string().trim().min(1, "Falta la sección.").max(40), title: z.string().trim().min(1, "Falta el título.").max(120), text: z.string().trim().max(1500), href: optionalHttpUrl() })).max(40),
});

/**
 * Guarda los textos del panel del creador. Errores por campo y por fila (#267); queda el antes/después (#158) y no
 * pisa una versión que otra persona haya cambiado mientras se editaba (como Parámetros y la ayuda del artista).
 */
export async function savePanel(input: unknown, version: string | null): Promise<ActionState & { version?: string }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "config.edit");
  if (denied) return { error: denied };
  const p = schema.safeParse(input);
  if (!p.success) return invalid(p.error, LABELS);
  // Con la versión de los textos del código: lo que se guarda ahora ya parte de ellos y manda sobre los de por defecto (N6).
  const r = await saveConfig("app.panel", { ...p.data, text_version: PANEL_TEXT_VERSION }, s.userId, { expectedUpdatedAt: version, description: "Panel de creador: comunidad, cobros, estadísticas y ayuda", revalidate: [["/app/creador", "layout"], ["/app/artista", "layout"], ["/app/admin/panel"], ["/legal", "page"]], legalFields: ["payout_min_eur"], legalDefaults: { payout_min_eur: DEFAULT_PANEL.payout_min_eur } });
  // Los textos del panel van en caché entre peticiones (getPanelContent): se invalida al guardar.
  if (r.ok) updateTag(PANEL_TAG);
  // El mínimo de cobro sale en los términos ({cobro_minimo}): si cambia, hay versión nueva y se vuelven a aceptar.
  return r.ok ? { ok: true, version: r.updatedAt, info: r.termsBumped ? "Se ha publicado una versión nueva de los términos: creadores y artistas tendrán que aceptarlos de nuevo al entrar." : undefined } : { error: r.error };
}
