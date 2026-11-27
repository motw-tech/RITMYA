/** Lo que comparten los pasos del asistente: ejecutar una acción con su estado de carga y su error. */
export interface StepProps {
  pending: boolean;
  error: string | null;
  run: (fn: () => Promise<{ ok: boolean; error?: string }>, then?: () => void) => void;
  go: (n: number) => void;
}

/** Mensaje de error de un paso, anunciado por los lectores de pantalla (#127). */
export function StepError({ error }: { error: string | null }) {
  return error ? <p role="alert" className="au-err text-sm text-[#ff8a73]">{error}</p> : null;
}
