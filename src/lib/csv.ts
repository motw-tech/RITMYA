/**
 * CSV para Excel en español (#247): separador `;`, UTF-8 con BOM, comillas cuando hace falta e importes con
 * coma decimal. Las celdas que empiezan por = + - @ se escapan para que Excel no las ejecute como fórmula.
 */
export type Cell = string | number | null | undefined;

function cell(v: Cell): string {
  if (v == null) return "";
  let s = typeof v === "number" ? String(v).replace(".", ",") : v;
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const BOM = String.fromCharCode(0xfeff);

export function toCsv(header: string[], rows: Cell[][]): string {
  return BOM + [header, ...rows].map((r) => r.map(cell).join(";")).join("\r\n") + "\r\n";
}

/** Céntimos → 1234,56 (número sin símbolo, para que Excel lo lea como número). */
export const eurCell = (cents: number | null | undefined): Cell => (cents == null ? null : Number((cents / 100).toFixed(2)));

export function csvResponse(filename: string, body: string): Response {
  return new Response(body, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${filename.replace(/[^\w.-]+/g, "_")}"`,
      "cache-control": "no-store",
    },
  });
}
