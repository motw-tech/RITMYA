/**
 * Contabilidad sencilla para los socios (reunión del 06/11/2026). Funciones puras sobre el resumen mensual que devuelve
 * admin_accounting_summary (supabase/migrations/20261107110000_contabilidad.sql): totales, filas para la tabla y el CSV.
 */

export interface AccountingMonth {
  month: string; // AAAA-MM
  deposits: number;
  refunds: number;
  service: number;
  margin: number;
  service_fees: number;
  payout_fees: number;
  creators_paid: number;
  ritmya_costs: number;
  manual_income: number;
  manual_expense: number;
  result: number;
}

export interface AccountingSummary {
  months: AccountingMonth[];
  /** Dinero de clientes aún sin gastar (saldo de todas las organizaciones, neto). */
  orgs_balance: number;
  /** Lo que se debe a los creadores (pendiente y disponible, sin pedir). */
  creators_owed: number;
  /** Cobros pedidos aún sin pagar (neto). */
  payouts_open: number;
}

export const ACCOUNTING_FIELDS: { key: Exclude<keyof AccountingMonth, "month">; label: string; group: "flujo" | "ingreso" | "gasto" | "resultado"; help: string }[] = [
  { key: "deposits", label: "Ingresos de artistas", group: "flujo", help: "Lo que han pagado las organizaciones (transferencias y tarjeta), sin los anulados." },
  { key: "refunds", label: "Devoluciones a artistas", group: "flujo", help: "Saldo devuelto a organizaciones." },
  { key: "creators_paid", label: "Pagado a creadores", group: "flujo", help: "Cobros a creadores marcados como pagados (neto transferido)." },
  { key: "service", label: "Servicio de Ritmya", group: "ingreso", help: "Comisión de servicio descontada en cada ingreso de las organizaciones (el % de cada una; por defecto, el 20 %)." },
  { key: "margin", label: "Comisión de creadores", group: "ingreso", help: "Diferencia entre lo que paga el presupuesto por cada vídeo y lo que recibe el creador: la comisión del 10 % y, en propuestas anteriores al 11/11, el sobreprecio." },
  { key: "service_fees", label: "Cuotas de servicios", group: "ingreso", help: "Servicios contratados con cuota fija (elegir creadores, crear el trend, gestionar aprobaciones)." },
  { key: "payout_fees", label: "Gestión de cobros", group: "ingreso", help: "Lo descontado a los creadores por cobrar antes de tiempo y por transferencia a un banco que no es Revolut (cobros pagados)." },
  { key: "manual_income", label: "Otros ingresos", group: "ingreso", help: "Apuntes manuales de ingresos." },
  { key: "ritmya_costs", label: "Premios, ajustes y referidos", group: "gasto", help: "Dinero a creadores que paga Ritmya: premios y bonus que asume, ajustes y comisiones de referidos." },
  { key: "manual_expense", label: "Otros gastos", group: "gasto", help: "Apuntes manuales de gastos (diseño, dominio, gestoría…)." },
  { key: "result", label: "Resultado de Ritmya", group: "resultado", help: "Ingresos de Ritmya − gastos." },
];

const ZERO: Omit<AccountingMonth, "month"> = { deposits: 0, refunds: 0, service: 0, margin: 0, service_fees: 0, payout_fees: 0, creators_paid: 0, ritmya_costs: 0, manual_income: 0, manual_expense: 0, result: 0 };

/** Lee el JSON de la función SQL con números (los bigint pueden llegar como texto). */
export function parseAccounting(raw: unknown): AccountingSummary {
  const r = (raw ?? {}) as Record<string, unknown>;
  const num = (v: unknown) => Number(v ?? 0) || 0;
  const months = Array.isArray(r.months) ? (r.months as Record<string, unknown>[]) : [];
  return {
    months: months.map((m) => {
      const out = { month: String(m.month ?? "") } as AccountingMonth;
      for (const k of Object.keys(ZERO) as (keyof typeof ZERO)[]) out[k] = num(m[k]);
      return out;
    }),
    orgs_balance: num(r.orgs_balance),
    creators_owed: num(r.creators_owed),
    payouts_open: num(r.payouts_open),
  };
}

/** Suma de todos los meses. */
export function accountingTotals(months: AccountingMonth[]): Omit<AccountingMonth, "month"> {
  const t = { ...ZERO };
  for (const m of months) for (const k of Object.keys(ZERO) as (keyof typeof ZERO)[]) t[k] += m[k];
  return t;
}

/** Ingresos y gastos de Ritmya de un mes (o de los totales). */
export function ritmyaIncome(m: Omit<AccountingMonth, "month">): number {
  return m.service + m.margin + m.service_fees + m.payout_fees + m.manual_income;
}
export function ritmyaCosts(m: Omit<AccountingMonth, "month">): number {
  return m.ritmya_costs + m.manual_expense;
}

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
/** «2026-11» → «noviembre 2026». */
export function monthLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return y && m ? `${MONTHS[m - 1]} ${y}` : ym;
}

export const ENTITY_LABEL: Record<string, string> = { es: "Sociedad española", llc: "LLC (EE. UU.)", other: "Otra" };
export const ENTRY_CATEGORIES = ["Diseño", "Programación", "Dominio y hosting", "Gestoría", "Publicidad", "Pasarela de pago", "Bancos", "Impuestos", "Clientes fuera de la plataforma", "Otros"];
