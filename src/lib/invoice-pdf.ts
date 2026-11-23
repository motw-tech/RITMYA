import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatIban, type InvoiceClient, type InvoiceIssuer } from "@/lib/invoices";

/**
 * PDF de una factura emitida desde la plataforma (A4, en español), generado al descargarla a partir de la fila
 * guardada (número, importes y la copia de los datos del emisor y del cliente). pdf-lib es JavaScript puro: funciona
 * en las funciones de Vercel sin binarios ni fuentes externas (Helvetica estándar, codificación WinAnsi: cubre
 * acentos, ñ, «», €; cualquier otro carácter se sustituye por «?»).
 */
export interface InvoicePdfData {
  number: string;
  /** YYYY-MM-DD */
  issued_at: string;
  concept: string;
  base_cents: number;
  vat_pct: number;
  vat_cents: number;
  total_cents: number;
  issuer: InvoiceIssuer;
  client: InvoiceClient;
  /** Anulada: se marca en el PDF. */
  void?: boolean;
  /** Rectificativa (RD 1619/2012, art. 15): la factura que rectifica y el motivo. Importes en negativo. */
  rectifies?: { number: string; issued_at: string; reason: string } | null;
}

const A4: [number, number] = [595.28, 841.89];
const M = 56; // margen
const INK = rgb(0.1, 0.1, 0.12);
const MUTED = rgb(0.42, 0.42, 0.46);
const LINE = rgb(0.85, 0.85, 0.88);
const BRAND = rgb(1, 0.353, 0.212); // #ff5a36

/** 1234567 → «12.345,67 €» (siempre con dos decimales y separador de miles, como en una factura). */
export function eurPdf(cents: number): string {
  const n = new Intl.NumberFormat("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: "always" } as Intl.NumberFormatOptions).format(cents / 100);
  return `${n} €`;
}

function dateEs(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ymd;
}

function pctEs(p: number): string {
  return `${Number(p.toFixed(2)).toLocaleString("es-ES")} %`;
}

export async function renderInvoicePdf(d: InvoicePdfData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${d.rectifies ? "Factura rectificativa" : "Factura"} ${d.number}`);
  doc.setAuthor(d.issuer.legal_name);
  doc.setCreator("Ritmya");
  doc.setProducer("Ritmya");
  doc.setLanguage("es-ES");
  const page = doc.addPage(A4);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const charset = new Set(font.getCharacterSet());
  // Solo caracteres que la fuente estándar sabe dibujar (si no, pdf-lib lanza un error al escribir).
  const clean = (s: string) => Array.from(s.normalize("NFC").replace(/[\u2028\u2029\t]/g, " ").replace(/[\u202f\u00a0]/g, " "), (ch) => (ch === "\n" || charset.has(ch.codePointAt(0)!) ? ch : "?")).join("");

  const [W, H] = A4;
  const text = (p: PDFPage, s: string, x: number, y: number, size = 10, f: PDFFont = font, color = INK) => p.drawText(clean(s), { x, y, size, font: f, color });
  const right = (p: PDFPage, s: string, xRight: number, y: number, size = 10, f: PDFFont = font, color = INK) => {
    const c = clean(s);
    p.drawText(c, { x: xRight - f.widthOfTextAtSize(c, size), y, size, font: f, color });
  };
  /** Parte un texto en líneas que caben en `width` (respeta los saltos de línea de la dirección). */
  const wrap = (s: string, width: number, size = 10, f: PDFFont = font): string[] => {
    const out: string[] = [];
    for (const para of clean(s).split(/\r?\n/)) {
      let line = "";
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${word}` : word;
        if (f.widthOfTextAtSize(next, size) <= width || !line) line = next;
        else {
          out.push(line);
          line = word;
        }
      }
      if (line) out.push(line);
    }
    return out;
  };
  const lines = (p: PDFPage, ls: string[], x: number, y: number, size = 10, lead = 14, color = INK) => {
    ls.forEach((l, i) => p.drawText(l, { x, y: y - i * lead, size, font, color }));
    return y - ls.length * lead;
  };

  // ---------- Cabecera ----------
  let y = H - M;
  page.drawRectangle({ x: 0, y: H - 8, width: W, height: 8, color: BRAND });
  text(page, d.rectifies ? "FACTURA RECTIFICATIVA" : "FACTURA", M, y - 14, d.rectifies ? 20 : 24, bold);
  right(page, `Nº ${d.number}`, W - M, y - 6, 12, bold);
  right(page, `Fecha de emisión: ${dateEs(d.issued_at)}`, W - M, y - 22, 10, font, MUTED);
  if (d.void) right(page, "ANULADA", W - M, y - 40, 12, bold, rgb(0.75, 0.1, 0.1));
  y -= 64;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1, color: LINE });

  // ---------- Emisor y cliente ----------
  const colW = (W - 2 * M - 24) / 2;
  const block = (title: string, name: string, taxId: string, address: string, extra: string | null, x: number, top: number) => {
    text(page, title, x, top, 8, bold, MUTED);
    const nameLines = wrap(name, colW, 11, bold);
    nameLines.forEach((l, i) => page.drawText(l, { x, y: top - 16 - i * 14, size: 11, font: bold, color: INK }));
    let yy = top - 16 - nameLines.length * 14;
    yy = lines(page, [`NIF/CIF: ${clean(taxId)}`], x, yy, 10, 14);
    yy = lines(page, wrap(address, colW), x, yy, 10, 14);
    if (extra) yy = lines(page, [clean(extra)], x, yy, 10, 14, MUTED);
    return yy;
  };
  const top = y - 24;
  const yIssuer = block("EMISOR", d.issuer.legal_name, d.issuer.tax_id, d.issuer.address, d.issuer.email || null, M, top);
  const yClient = block("CLIENTE", d.client.name, d.client.tax_id, d.client.address, null, M + colW + 24, top);
  y = Math.min(yIssuer, yClient) - 28;

  // ---------- Factura rectificada (art. 15 RD 1619/2012) ----------
  if (d.rectifies) {
    text(page, "FACTURA QUE SE RECTIFICA", M, y, 8, bold, MUTED);
    y -= 16;
    text(page, `Nº ${d.rectifies.number} · fecha de emisión ${dateEs(d.rectifies.issued_at)}`, M, y, 10, bold);
    y -= 15;
    y = lines(page, wrap(`Motivo: ${d.rectifies.reason}`, W - 2 * M), M, y, 10, 14) - 18;
  }

  // ---------- Línea de concepto ----------
  const xAmount = W - M;
  page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 22, color: rgb(0.96, 0.96, 0.97) });
  text(page, "Concepto", M + 8, y, 9, bold, MUTED);
  right(page, "Importe", xAmount - 8, y, 9, bold, MUTED);
  y -= 26;
  const conceptLines = wrap(d.concept, W - 2 * M - 140);
  lines(page, conceptLines, M + 8, y, 10, 14);
  right(page, eurPdf(d.base_cents), xAmount - 8, y);
  y -= conceptLines.length * 14 + 8;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1, color: LINE });

  // ---------- Totales ----------
  y -= 22;
  const xLabel = W - M - 220;
  text(page, "Base imponible", xLabel, y);
  right(page, eurPdf(d.base_cents), xAmount - 8, y);
  y -= 18;
  text(page, `IVA (${pctEs(d.vat_pct)})`, xLabel, y);
  right(page, eurPdf(d.vat_cents), xAmount - 8, y);
  y -= 12;
  page.drawLine({ start: { x: xLabel, y }, end: { x: W - M, y }, thickness: 1, color: INK });
  y -= 20;
  text(page, "TOTAL", xLabel, y, 13, bold);
  right(page, eurPdf(d.total_cents), xAmount - 8, y, 13, bold);

  // ---------- Forma de pago (datos bancarios copiados al emitirla; las anteriores al 13/11/2026 no los tienen) ----------
  const bank = d.issuer.bank;
  if (bank?.iban && !d.rectifies) {
    y -= 46;
    text(page, "FORMA DE PAGO", M, y, 8, bold, MUTED);
    y -= 16;
    text(page, "Transferencia bancaria", M, y, 10, bold);
    const rows: [string, string][] = [
      ["Titular", bank.holder],
      ["Banco", [bank.bank, bank.bank_address].filter(Boolean).join(" · ")],
      ["IBAN", formatIban(bank.iban)],
      ["BIC/SWIFT", bank.bic],
    ].filter((r): r is [string, string] => !!r[1]);
    for (const [k, v] of rows) {
      y -= 15;
      text(page, k, M, y, 9, font, MUTED);
      text(page, v, M + 70, y, 10, k === "IBAN" ? bold : font);
    }
    y -= 15;
    text(page, `Indica el número de factura (${d.number}) en el concepto de la transferencia.`, M, y, 8, font, MUTED);
  }

  // ---------- Pie ----------
  const foot = [
    `${d.issuer.legal_name} · NIF/CIF ${d.issuer.tax_id}${d.issuer.email ? ` · ${d.issuer.email}` : ""}`,
    "Factura emitida a través de Ritmya. Conserve este documento a efectos fiscales.",
  ];
  page.drawLine({ start: { x: M, y: M + 30 }, end: { x: W - M, y: M + 30 }, thickness: 0.5, color: LINE });
  foot.forEach((l, i) => {
    const c = clean(l);
    page.drawText(c, { x: (W - font.widthOfTextAtSize(c, 8)) / 2, y: M + 16 - i * 11, size: 8, font, color: MUTED });
  });

  return doc.save();
}
