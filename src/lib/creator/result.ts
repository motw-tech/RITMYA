/** Resultado común de las acciones del panel del creador y del onboarding (#237). */
export interface ActionResult<T = undefined> {
  ok: boolean;
  error?: string;
  /** Campo al que se refiere el error (para marcarlo en el formulario). */
  field?: string;
  data?: T;
}

export const ok = <T = undefined,>(data?: T): ActionResult<T> => ({ ok: true, data });
export const fail = <T = undefined,>(error: string, field?: string): ActionResult<T> => ({ ok: false, error, field });

/** Mensaje de un formulario: éxito o error, para FormMessage. */
export type Msg = { ok: boolean; text: string } | null;
export const toMsg = (r: { ok: boolean; error?: string }, okText: string): Msg => (r.ok ? { ok: true, text: okText } : { ok: false, text: r.error ?? "No se ha podido completar. Inténtalo de nuevo." });
