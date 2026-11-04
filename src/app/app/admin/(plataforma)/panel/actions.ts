"use server";
import { requireRole } from "@/lib/auth";
import { saveConfig } from "@/lib/config-write";
import { permissionError } from "@/lib/admin-permissions";
import { invalid, optionalHttpUrl, whatsappNumber, z } from "@/lib/validation";
import type { ActionState } from "@/lib/action-state";

const LABELS: Record<string, string> = {
  community_url: "Enlace de la comunidad",
  extra_url: "Enlace del 2º bloque",
  support_email: "Email de soporte",
  support_whatsapp: "WhatsApp de soporte",
  payout_min_eur: "Mínimo para pedir cobro",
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
  // Mayor que 0: un mínimo de 0 € dejaría pedir cobros de cualquier importe (#167).
  payout_min_eur: z.number("Escribe el mínimo en euros.").gt(0, "El mínimo para pedir cobro tiene que ser mayor que 0 €.").max(10000),
  payout_days: z.string().trim().max(120),
  payout_note: z.string().trim().max(600),
  invoice_note: z.string().trim().max(600),
  stats_instructions: z.string().trim().max(800),
  ranking_prizes: z.array(z.string().trim().max(200)).max(3),
  help_rules: z.array(z.string().trim().min(1, "Norma vacía: escríbela o quítala.").max(300)).max(20),
  help_faq: z.array(z.object({ category: z.string().trim().min(1, "Falta la categoría.").max(40), q: z.string().trim().min(1, "Falta la pregunta.").max(200), a: z.string().trim().min(1, "Falta la respuesta.").max(1500) })).max(60),
  help_guides: z.array(z.object({ section: z.string().trim().min(1, "Falta la sección.").max(40), title: z.string().trim().min(1, "Falta el título.").max(120), text: z.string().trim().max(1500), href: optionalHttpUrl() })).max(40),
});

/** Guarda los textos del panel del creador. Errores por campo y por fila (#267); queda el antes/después (#158). */
export async function savePanel(input: unknown): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "config.edit");
  if (denied) return { error: denied };
  const p = schema.safeParse(input);
  if (!p.success) return invalid(p.error, LABELS);
  const r = await saveConfig("app.panel", p.data, s.userId, { description: "Panel de creador: comunidad, cobros, estadísticas y ayuda", revalidate: [["/app/creador", "layout"], ["/app/artista", "layout"], ["/app/admin/panel"]] });
  return r.ok ? { ok: true } : { error: r.error };
}
