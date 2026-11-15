"use client";

/**
 * Segunda confirmación al borrar algo con cosas pendientes (reunión del 10/11/2026): dice qué hay pendiente y qué
 * pasará, y deja seguir con un botón claramente destructivo.
 */
export function ForceDeleteNotice({ text, pending, onForce, onCancel, className = "" }: { text: string; pending: boolean; onForce: () => void; onCancel: () => void; className?: string }) {
  return (
    <span role="alert" className={`inline-flex w-64 max-w-[80vw] flex-wrap items-center gap-1 whitespace-normal rounded-lg border border-danger/30 bg-danger/5 p-2 text-left text-xs ${className}`}>
      <span className="w-full"><strong>Tiene cosas pendientes.</strong> {text}</span>
      <button type="button" className="btn-ghost px-2 text-xs font-semibold text-danger" disabled={pending} onClick={onForce}>{pending ? "Eliminando…" : "Eliminar igualmente"}</button>
      <button type="button" className="btn-ghost px-2 text-xs" disabled={pending} onClick={onCancel}>Cancelar</button>
    </span>
  );
}
