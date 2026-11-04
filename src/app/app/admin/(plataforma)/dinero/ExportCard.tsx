import { Card } from "@/components/app/ui";

/** Descargas CSV para la contabilidad, por rango de fechas (#182). */
export function ExportCard() {
  const today = new Date();
  const qStart = new Date(today.getFullYear(), Math.floor(today.getMonth() / 3) * 3, 1);
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return (
    <Card title="Exportar para contabilidad (CSV)" className="mt-6">
      <p className="mb-3 text-xs text-muted">Se abre en Excel o Google Sheets (separador «;», importes en euros con coma decimal). Al final de cada archivo van los totales por concepto: servicio cobrado a las organizaciones y gestión cobrada a los creadores.</p>
      <form action="/app/admin/exportar" method="get" className="grid gap-3 sm:grid-cols-4">
        <div>
          <label className="label" htmlFor="exp-tipo">Qué</label>
          <select id="exp-tipo" name="tipo" className="input" defaultValue="cobros">
            <option value="cobros">Cobros a creadores (con gestión)</option>
            <option value="movimientos">Movimientos de creadores</option>
            <option value="organizaciones">Movimientos de organizaciones (ingresos, servicio, cargos)</option>
            <option value="facturas">Facturas emitidas a organizaciones</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="exp-desde">Desde</label>
          <input id="exp-desde" name="desde" type="date" className="input" defaultValue={iso(qStart)} required />
        </div>
        <div>
          <label className="label" htmlFor="exp-hasta">Hasta</label>
          <input id="exp-hasta" name="hasta" type="date" className="input" defaultValue={iso(today)} required />
        </div>
        <div className="self-end">
          <button className="btn-primary w-full">Descargar CSV</button>
        </div>
      </form>
    </Card>
  );
}
