import { z } from "zod";

/**
 * Importes que se escriben a mano (C10 de la auditoría de Joan, 06/12/2026). El campo `type=number` del navegador
 * entendía «12.75» como 1.275 (WebKit en es-ES toma el punto como separador de miles): los precios van ahora en un
 * campo de texto con `inputMode="decimal"` y este analizador propio.
 *
 * Acepta «12», «12,5», «12,50», «12.5», «12.75», «12 €», «€12», «1.250», «1.250,50», «1,250.50» y «1 250». Reglas:
 * - con punto y coma a la vez, el que va el último es el decimal y el otro separa miles;
 * - con una sola coma, siempre es decimal (como se escribe en España);
 * - con un solo punto, es decimal salvo que lleve justo tres cifras detrás («1.250» son mil doscientos cincuenta);
 * - con varios puntos o varias comas, son separadores de miles (en grupos de tres).
 * Como mucho dos decimales y nunca negativo: si no se entiende, devuelve null.
 */
export function parseEurInput(raw: string | number | null | undefined): number | null {
  if (raw == null) return null;
  if (typeof raw === "number") return Number.isFinite(raw) && raw >= 0 ? Math.round(raw * 100) / 100 : null;
  let s = raw.replace(/[\s  ]/g, "").replace(/€|eur(os?)?$/gi, "").replace(/^\+/, "");
  if (!s || !/^[\d.,]+$/.test(s)) return null;
  // «12,» o «12.» mientras se escribe: todavía son 12.
  if (/^\d+[.,]$/.test(s)) s = s.slice(0, -1);
  const dots = (s.match(/\./g) ?? []).length;
  const commas = (s.match(/,/g) ?? []).length;
  const grouped = (sep: string) => new RegExp(`^\\d{1,3}(\\${sep}\\d{3})+$`).test(s);
  if (dots && commas) {
    const dec = s.lastIndexOf(".") > s.lastIndexOf(",") ? "." : ",";
    const thousands = dec === "." ? "," : ".";
    const [int, frac, ...rest] = s.split(dec);
    if (rest.length || !new RegExp(`^\\d{1,3}(\\${thousands}\\d{3})*$`).test(int)) return null;
    s = `${int.split(thousands).join("")}.${frac}`;
  } else if (commas > 1) {
    if (!grouped(",")) return null;
    s = s.replace(/,/g, "");
  } else if (commas === 1) {
    s = s.replace(",", ".");
  } else if (dots > 1) {
    if (!grouped(".")) return null;
    s = s.replace(/\./g, "");
  } else if (dots === 1 && /^\d{1,3}\.\d{3}$/.test(s)) {
    s = s.replace(".", "");
  }
  if (!/^\d+(\.\d{1,2})?$/.test(s) && !/^\d*\.\d{1,2}$/.test(s)) return null;
  const n = Number(s.startsWith(".") ? `0${s}` : s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

/**
 * Importe en euros enteros escrito a mano (ampliar o bajar el presupuesto: el servidor solo admite euros enteros). Antes
 * se redondeaba sin decir nada (100,50 € pedía 101 €; auditoría post-Joan): con céntimos o sin entenderse, `cents` es 0
 * (el botón queda desactivado) y `problem` dice por qué.
 */
export function wholeEurInput(raw: string): { cents: number; problem: string | null } {
  if (raw.trim() === "") return { cents: 0, problem: null };
  const eur = parseEurInput(raw);
  if (eur == null) return { cents: 0, problem: "Escribe el importe en euros, por ejemplo 250." };
  if (!Number.isInteger(eur)) return { cents: 0, problem: "En euros enteros, sin céntimos." };
  return { cents: eur * 100, problem: null };
}

/** Céntimos de un importe en euros (sin errores de coma flotante: 12,35 € son 1.235 céntimos). */
export const eurToCents = (eur: number) => Math.round(eur * 100);

/** «12», «12,5» o «12,50» para volver a pintar el campo (sin «€» ni separador de miles: se edita mejor). */
export function formatEurInput(eur: number | null | undefined): string {
  if (eur == null || !Number.isFinite(eur)) return "";
  const cents = eurToCents(eur);
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2).replace(".", ",");
}

/**
 * Importe en euros con como mucho dos decimales, para las acciones del servidor. `label` va en los mensajes
 * («Indica tu precio por vídeo en euros.»).
 */
export const eurAmountSchema = (opts: { min: number; max: number; required: string; minText?: string; maxText?: string }) =>
  z
    .number({ error: opts.required })
    .refine((v) => Number.isFinite(v), opts.required)
    .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "Como mucho dos decimales (por ejemplo, 12,50).")
    .refine((v) => v >= opts.min, opts.minText ?? `Mínimo ${formatEurInput(opts.min)} €.`)
    .refine((v) => v <= opts.max, opts.maxText ?? `Máximo ${formatEurInput(opts.max)} €.`);
