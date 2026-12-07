/**
 * Error de un campo, debajo de él (C12 de la auditoría de Joan): todos los campos que fallan se marcan a la vez. El
 * campo lo enlaza con `aria-describedby` (`fieldA11y`).
 */
export function FieldError({ id, text }: { id: string; text?: string | null }) {
  if (!text) return null;
  return (
    <p id={id} className="mt-1 text-xs text-danger">
      {text}
    </p>
  );
}

/** Atributos de accesibilidad de un campo con error: `aria-invalid` y el id de su mensaje. */
export const fieldA11y = (errors: Record<string, string> | null | undefined, name: string, errId: string) =>
  errors?.[name] ? ({ "aria-invalid": true, "aria-describedby": errId } as const) : {};
