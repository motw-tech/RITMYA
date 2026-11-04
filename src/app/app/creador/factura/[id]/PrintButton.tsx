"use client";

export function PrintButton() {
  return (
    <button type="button" className="rounded-full bg-neutral-900 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-700" onClick={() => window.print()}>
      Imprimir o guardar en PDF
    </button>
  );
}
