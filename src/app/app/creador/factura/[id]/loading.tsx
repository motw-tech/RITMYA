/** Mientras carga la plantilla de factura: el mismo marco blanco que la página, para que el clic responda al instante. */
export default function InvoiceLoading() {
  return (
    <main aria-busy="true" aria-live="polite" className="mx-auto max-w-3xl space-y-4 bg-white p-8">
      <span className="sr-only">Cargando…</span>
      <div className="h-4 w-80 max-w-full animate-pulse rounded bg-neutral-200" />
      <div className="h-8 w-40 animate-pulse rounded-lg bg-neutral-200" />
      <div className="h-40 animate-pulse rounded-lg bg-neutral-100" />
      <div className="h-40 animate-pulse rounded-lg bg-neutral-100" />
    </main>
  );
}
