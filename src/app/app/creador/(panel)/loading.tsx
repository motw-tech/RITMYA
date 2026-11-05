/** Mientras carga una página del panel de creador: el menú queda visible y el clic responde al instante. */
export default function CreatorLoading() {
  return (
    <div aria-busy="true" aria-live="polite" className="space-y-4">
      <span className="sr-only">Cargando…</span>
      <div className="h-[120px] animate-pulse rounded-[18px] border border-white/10 bg-white/5" />
      <div className="h-4 w-80 max-w-full animate-pulse rounded bg-white/10" />
      <div className="h-40 animate-pulse rounded-2xl border border-white/10 bg-white/5" />
      <div className="h-40 animate-pulse rounded-2xl border border-white/10 bg-white/5" />
    </div>
  );
}
