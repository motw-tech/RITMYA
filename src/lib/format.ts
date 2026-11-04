/** Formato de cifras de la web pública (es-ES: coma decimal y punto de miles). Un solo sitio para todos los componentes. */

const nf = (opts: Intl.NumberFormatOptions) => new Intl.NumberFormat("es-ES", opts);

/** 1500 → "1.500 €"; con decimales: 7.8 → "7,8 €". */
export function formatEur(n: number, decimals = 0): string {
  return nf({ style: "currency", currency: "EUR", minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: "always" }).format(n);
}

/** 12000 → "12.000". (Intl no pone punto de miles en números de 4 cifras en es-ES; aquí siempre se agrupa.) */
export function formatInt(n: number): string {
  return nf({ maximumFractionDigits: 0, useGrouping: "always" }).format(Math.round(n));
}

/** Número con decimales fijos: 4.25 → "4,3" (1 decimal). */
export function formatDecimal(n: number, decimals = 1): string {
  return nf({ minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: "always" }).format(n);
}

/** Views abreviadas: 950 → "950", 120000 → "120K", 1800000 → "1,8M". */
export function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${nf({ maximumFractionDigits: 1 }).format(n / 1_000_000)}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}K`;
  return String(Math.round(n));
}

/** Porcentaje: 2.5 → "2,5 %". */
export function formatPct(n: number): string {
  return `${nf({ maximumFractionDigits: 2 }).format(n)} %`;
}
