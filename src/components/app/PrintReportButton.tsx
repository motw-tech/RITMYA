"use client";

import { Icon } from "@/components/app/icons";

/** «Descargar PDF» del informe de campaña: abre el diálogo de impresión del navegador (Guardar como PDF). No se imprime. */
export function PrintReportButton({ className = "" }: { className?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className={`rpt-noprint btn-primary min-h-11 text-sm ${className}`}>
      <Icon name="invoice" size={16} /> Descargar PDF
    </button>
  );
}
