"use server";
import { requireRole } from "@/lib/auth";
import { saveConfig } from "@/lib/config-write";
import { permissionError } from "@/lib/admin-permissions";
import { invalid, z } from "@/lib/validation";
import type { SaveResult } from "./actions";

// Números obligatorios: un campo vacío no se convierte en 0 (#167); el formulario envía null si está vacío.
const eur = (label: string) => z.number(`${label}: escribe un número.`).min(0, `${label}: no puede ser negativo.`).max(100_000, `${label}: demasiado alto.`);

const servicesSchema = z.object({
  select_fee_per_1000: eur("Elegir creadores (por cada 1.000 €)"),
  select_fee_min: eur("Elegir creadores (mínimo)"),
  trend_fee: eur("Crear el trend"),
  review_fee: eur("Gestionar las aprobaciones"),
  all_fee: eur("Hacedlo todo por mí"),
});

/**
 * Precios de los servicios de Ritmya con cuota fija (reunión del 06/11/2026). Los ve el artista en el formulario de
 * campaña; la cuota se fija al enviarla y se cobra al publicarla: cambiarlos no toca las campañas ya enviadas.
 */
export async function saveServicePrices(input: unknown, version: string | null): Promise<SaveResult> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "config.edit");
  if (denied) return { error: denied };
  const p = servicesSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const r = await saveConfig("services", p.data, s.userId, {
    expectedUpdatedAt: version,
    description: "Servicios de Ritmya con cuota fija: elegir creadores (€ por cada 1.000 € de presupuesto, con mínimo), crear el trend y gestionar las aprobaciones",
    revalidate: [["/app/artista", "layout"], ["/app/admin/parametros", "page"]],
  });
  return r.ok ? { ok: true, version: r.updatedAt, info: "Las campañas ya enviadas conservan la cuota con la que se enviaron." } : { error: r.error };
}
