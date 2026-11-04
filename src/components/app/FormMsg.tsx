import type { ActionState } from "@/lib/action-state";

/**
 * Mensaje de resultado de un formulario (#187, #190). La región aria-live está siempre montada para que el lector
 * de pantalla anuncie el éxito; los errores van con role="alert".
 */
export function FormMsg({ state, okText = "Hecho.", className = "" }: { state: ActionState; okText?: string; className?: string }) {
  return (
    <div role="status" aria-live="polite" className={className}>
      {state.error ? (
        <p role="alert" className="text-sm text-danger">{state.error}</p>
      ) : state.ok ? (
        <p className="text-sm text-ok">{[okText, state.info].filter(Boolean).join(" ")}</p>
      ) : null}
    </div>
  );
}

/** Error de un campo concreto, enlazado con aria-describedby (ver `fieldA11y`). */
export function FieldError({ state, name }: { state: ActionState; name: string }) {
  const msg = state.fieldErrors?.[name];
  if (!msg) return null;
  return (
    <p id={`${name.replace(/\W/g, "-")}-error`} className="mt-1 text-xs text-danger">
      {msg}
    </p>
  );
}

/** Atributos de accesibilidad de un campo según su error. */
export function fieldA11y(state: ActionState, name: string) {
  const err = state.fieldErrors?.[name];
  return err ? { "aria-invalid": true as const, "aria-describedby": `${name.replace(/\W/g, "-")}-error` } : {};
}
