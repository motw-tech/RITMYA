/** Resultado común de las acciones del panel del creador y del onboarding (#237). */
export interface ActionResult<T = undefined> {
  ok: boolean;
  error?: string;
  /** Campo al que se refiere el error (para marcarlo en el formulario). */
  field?: string;
  /** Todos los errores por campo a la vez (C12 de la auditoría de Joan): el primero también va en `error` y `field`. */
  fieldErrors?: Record<string, string>;
  data?: T;
}

export const ok = <T = undefined,>(data?: T): ActionResult<T> => ({ ok: true, data });
export const fail = <T = undefined,>(error: string, field?: string): ActionResult<T> => ({ ok: false, error, field });
/** Error con todos los campos que fallan (`allIssues`). */
export const failAll = <T = undefined,>(i: { error: string; field?: string; fieldErrors: Record<string, string> }): ActionResult<T> => ({ ok: false, ...i });

/** Mensaje de un formulario: éxito o error, para FormMessage. */
export type Msg = { ok: boolean; text: string } | null;
export const toMsg = (r: { ok: boolean; error?: string }, okText: string): Msg => (r.ok ? { ok: true, text: okText } : { ok: false, text: r.error ?? "No se ha podido completar. Inténtalo de nuevo." });
