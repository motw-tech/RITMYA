/**
 * Mediana de views puesta a mano por Ritmya (21/12/2026, @izaanperzz_: Chartex contaba vídeos que ya no eran públicos).
 * `median_manual_at` marca cuándo se escribió; mientras esté, ninguna lectura automática (tarea «cifras», «Releer», volver
 * a medir todas) cambia la mediana ni su verificación. Se quita al vaciarla o con «Volver a la lectura automática».
 */
type Previous = { median_views_30d: number | null; median_manual_at: string | null; verified: boolean };

/** Lo que se guarda de una lectura nueva: con la mediana a mano, se conservan la mediana y la verificación. */
export function keepManualMedian<T extends object>(fields: T, previous: Previous | null | undefined, opts: { sameAccount: boolean; release?: boolean }): T & { median_manual_at?: null } {
  if (!previous?.median_manual_at) return fields;
  // Otra cuenta (no hereda nada de la anterior) o el admin vuelve a la lectura automática.
  if (!opts.sameAccount || opts.release) return { ...fields, median_manual_at: null };
  return { ...fields, median_views_30d: previous.median_views_30d, verified: previous.verified };
}

/** Marca al guardar la ficha de la cuenta en el admin: solo cambia si se ha cambiado la mediana o el usuario. */
export function manualMedianMark(before: { handle: string; median_views_30d: number | null; median_manual_at: string | null }, after: { handle: string; median_views_30d: number | null }, now: string): string | null {
  if (after.median_views_30d == null) return null;
  if (after.median_views_30d !== before.median_views_30d) return now;
  return after.handle.toLowerCase() === before.handle.toLowerCase() ? before.median_manual_at : null;
}
