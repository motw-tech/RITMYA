/** Mientras carga una página del admin (las listas y la bandeja hacen varias consultas). */
export default function AdminLoading() {
  return (
    <div aria-busy="true" aria-live="polite" className="space-y-4">
      <span className="sr-only">Cargando…</span>
      <div className="h-8 w-56 animate-pulse rounded-lg bg-border/60" />
      <div className="h-4 w-80 max-w-full animate-pulse rounded bg-border/50" />
      <div className="h-40 animate-pulse rounded-[var(--radius-card)] bg-border/40" />
      <div className="h-40 animate-pulse rounded-[var(--radius-card)] bg-border/40" />
    </div>
  );
}
