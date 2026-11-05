import { Card } from "@/components/app/ui";
import { madridYmd } from "@/lib/dates";

/** Descargas CSV para la contabilidad, por rango de fechas (#182). Fechas por defecto en hora de Madrid. */
export function ExportCard() {
  // Hoy y el primer día del trimestre en Madrid (el servidor corre en UTC: de noche cambiaría de día).
  const today = madridYmd(new Date());
  const [y, m] = today.split("-").map(Number);
  const qStart = `${y}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, "0")}-01`;
  return (
    <Card title="Exportar para contabilidad (CSV)" className="mt-6">
      <p className="mb-3 text-xs text-muted">Se abre en Excel o Google Sheets (separador «;», importes en euros con coma decimal). Al final de cada archivo van sus totales: cobros, los de los cobros pagados en el rango (bruto, gestión cobrada a los creadores y neto transferido); movimientos de creadores, por tipo (sin cancelados); movimientos de organizaciones, por tipo (ingresos, servicio cobrado, cargos, devoluciones y ajustes); facturas, lo emitido (sin anuladas) y lo pendiente de cobro.</p>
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
          <input id="exp-desde" name="desde" type="date" className="input" defaultValue={qStart} required />
        </div>
        <div>
          <label className="label" htmlFor="exp-hasta">Hasta</label>
          <input id="exp-hasta" name="hasta" type="date" className="input" defaultValue={today} required />
        </div>
        <div className="self-end">
          <button className="btn-primary w-full">Descargar CSV</button>
        </div>
      </form>
    </Card>
  );
}
