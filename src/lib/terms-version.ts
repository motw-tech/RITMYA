import type { LegalContent } from "@/lib/site-content";
import { effectiveLegalDate, LEGAL_DEFAULTS_UPDATED_AT } from "@/lib/legal-defaults";
import { madridYmd } from "@/lib/dates";

/**
 * Versión de los términos y la privacidad que se guarda al aceptarlos (perfil, activity_log y formulario de contacto).
 * - Publicación desde Admin → Web → Legal: su fecha y hora exactas (`version`, ISO). Así dos publicaciones el mismo
 *   día son versiones distintas y vuelven a pedir la aceptación (antes la versión era solo la fecha).
 * - Textos guardados antes de existir `version` (o con una `version` que no es de su misma fecha): la fecha, como
 *   hasta ahora. Quien aceptó esa versión con formato fecha no tiene que volver a aceptar.
 * - Si alguna sección sigue al texto por defecto y este es más reciente: la fecha de los textos por defecto.
 * `legal` es lo guardado (sin aplicar effectiveLegalDate). Sin dependencias de servidor, para probarlo.
 */
export function legalVersion(legal: Pick<LegalContent, "updated_at" | "sections" | "version">, defaultsDate: string = LEGAL_DEFAULTS_UPDATED_AT): string {
  const date = effectiveLegalDate(legal, defaultsDate);
  if (date !== legal.updated_at) return date;
  const v = legal.version?.trim();
  // La fecha visible es la de Madrid y `version` va en UTC: entre las 00:00 y la 01:00/02:00 de Madrid el día UTC es el
  // anterior y la versión exacta se perdía (dos publicaciones esa noche contaban como la misma).
  return v && (v.startsWith(`${legal.updated_at}T`) || (!Number.isNaN(Date.parse(v)) && madridYmd(v) === legal.updated_at)) ? v : legal.updated_at;
}
