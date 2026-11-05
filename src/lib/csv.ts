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

/**
 * Cabecera Content-Disposition (#auditoría I12): `filename` en ASCII para navegadores antiguos y `filename*` en UTF-8
 * (RFC 6266/5987) para conservar acentos y eñes («vídeos-campaña.csv»).
 */
export function contentDisposition(filename: string): string {
  const clean = filename.replace(/[\u0000-\u001f"\\/]+/g, "_").trim() || "export.csv";
  const ascii = clean.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w.-]+/g, "_");
  const utf8 = encodeURIComponent(clean).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

export function csvResponse(filename: string, body: string): Response {
  return new Response(body, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": contentDisposition(filename),
      "cache-control": "no-store",
    },
  });
}
