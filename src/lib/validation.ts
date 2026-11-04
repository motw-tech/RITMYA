import { z } from "zod";
import type { ActionState } from "@/lib/action-state";

/**
 * Validación común del admin (#167, #262, #267):
 * - zod en español (mensajes propios para los errores más habituales; el resto, los del locale `es` de zod);
 * - preprocesadores para campos de formulario (vacío = sin valor, cifras con coma decimal);
 * - enlaces solo http(s);
 * - errores agrupados por campo para mostrarlos junto a cada input.
 * Importar `z` desde aquí (y no desde "zod") garantiza que la configuración en español está cargada.
 */

z.config(z.locales.es());
z.config({
  customError: (iss) => {
    switch (iss.code) {
      case "invalid_format":
        if (iss.format === "url") return "El enlace no es válido (tiene que empezar por https://).";
        if (iss.format === "email") return "El email no es válido.";
        if (iss.format === "uuid" || iss.format === "guid") return "Identificador no válido.";
        return "El formato no es válido.";
      case "too_small":
        if (iss.origin === "string") return Number(iss.minimum) <= 1 ? "Este campo es obligatorio." : `Escribe al menos ${iss.minimum} caracteres.`;
        if (iss.origin === "number") return `El valor mínimo es ${iss.minimum}.`;
        if (iss.origin === "array") return `Añade al menos ${iss.minimum}.`;
        return undefined;
      case "too_big":
        if (iss.origin === "string") return `Máximo ${iss.maximum} caracteres.`;
        if (iss.origin === "number") return `El valor máximo es ${iss.maximum}.`;
        if (iss.origin === "array") return `Como mucho ${iss.maximum} elementos.`;
        return undefined;
      case "invalid_type":
        if (iss.expected === "number") return "Escribe un número.";
        if (iss.input === undefined || iss.input === null) return "Este campo es obligatorio.";
        return "El valor no es válido.";
      case "invalid_value":
        return "Elige una de las opciones.";
      default:
        return undefined;
    }
  },
});

export { z };

/** "" (o solo espacios), null y undefined → undefined. Así un campo vacío no se convierte en 0 (#167). */
export function emptyToUndefined(v: unknown): unknown {
  if (v == null) return undefined;
  if (typeof v === "string" && v.trim() === "") return undefined;
  return v;
}

/**
 * Cifra escrita a mano: acepta coma o punto decimal ("90,50", "12.5"), sin separador de miles ni letras.
 * Devuelve NaN si no se entiende (para que zod dé el error en lugar de quedarse con los dígitos sueltos, #168).
 */
export function parseDecimal(v: unknown): unknown {
  const e = emptyToUndefined(v);
  if (typeof e !== "string") return e;
  const t = e.trim().replace(/\s/g, "").replace(/€$/, "");
  if (!/^-?\d+([.,]\d+)?$/.test(t)) return Number.NaN;
  return Number(t.replace(",", "."));
}

/** Número opcional de formulario: vacío = undefined (se guarda null), si no, número validado con `schema`. */
export const optionalNumber = (schema: z.ZodNumber) => z.preprocess(parseDecimal, schema.optional());
/** Número obligatorio de formulario (acepta coma decimal). */
export const requiredNumber = (schema: z.ZodNumber) => z.preprocess(parseDecimal, schema);
/** Entero opcional de formulario. */
export const optionalInt = (min: number, max: number) => optionalNumber(z.number().int("Escribe un número entero.").min(min).max(max));

export const uuid = () => z.string().uuid("Identificador no válido.");

/** Enlace http(s). `z.string().url()` acepta javascript:, data:, ftp:… (#262). */
export const httpUrl = (max = 400) =>
  z
    .string()
    .trim()
    .max(max)
    .url("El enlace no es válido (tiene que empezar por https://).")
    .refine((u) => /^https?:\/\/[^\s/]+/i.test(u), "Solo se admiten enlaces http:// o https://.");
/** Enlace http(s) opcional: "" = sin enlace. */
export const optionalHttpUrl = (max = 400) => z.union([z.literal(""), httpUrl(max)]).optional();

/** WhatsApp con prefijo del país, solo dígitos (8 a 15) (#262). */
export const whatsappNumber = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s+-]/g, ""))
  .refine((v) => v === "" || /^\d{8,15}$/.test(v), "Escribe el WhatsApp solo con números y el prefijo del país (p. ej. 34600111222).");

/** Primer error de cada campo ("faq.2.q" para filas). */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of error.issues) {
    const key = i.path.map(String).join(".") || "_";
    if (!out[key]) out[key] = i.message;
  }
  return out;
}

/**
 * Estado de error de una acción a partir de un ZodError: mensaje general con el primer campo afectado y los
 * errores por campo. `labels` traduce el nombre interno del campo al que ve el admin.
 */
export function invalid(error: z.ZodError, labels: Record<string, string> = {}, fallback = "Revisa los campos marcados."): ActionState {
  const errors = fieldErrors(error);
  const [first] = error.issues;
  const key = first?.path.map(String).join(".");
  const label = key ? labels[key] ?? labels[String(first.path[0])] : undefined;
  return { error: first ? (label ? `${label}: ${first.message}` : first.message) : fallback, fieldErrors: errors };
}
