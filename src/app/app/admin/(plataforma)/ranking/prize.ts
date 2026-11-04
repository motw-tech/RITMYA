import { madridMidnight, madridQuarter, type Quarter } from "@/lib/ranking-rules";

/** Trimestre a partir de su clave ("2026-Q3"). */
export function quarterFromKey(key: string): Quarter | null {
  const m = /^(\d{4})-Q([1-4])$/.exec(key);
  if (!m) return null;
  return madridQuarter(madridMidnight(Number(m[1]), (Number(m[2]) - 1) * 3, 15));
}

/** «T3 2026» (como lo escribimos en español). */
export const quarterNameEs = (q: Quarter) => q.label.replace(/^Q/, "T");

/** Motivo del bonus del premio (lo ve el creador en sus movimientos y sirve para saber si ya se entregó). */
export const prizeDescription = (q: Quarter, position: number) => `Premio ranking ${quarterNameEs(q)} · puesto ${position}`;

/** Importe que sugiere el texto del premio («Bono de 150 € y campaña destacada» → 150). */
export function prizeAmountEur(text: string | undefined): number | null {
  const m = /(\d+(?:[.,]\d+)?)\s*€/.exec(text ?? "");
  return m ? Number(m[1].replace(",", ".")) : null;
}
