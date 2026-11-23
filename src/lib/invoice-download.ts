import "server-only";
import { renderInvoicePdf } from "@/lib/invoice-pdf";
import { issuerMissing, readInvoiceIssuer, type InvoiceClient } from "@/lib/invoices";
import { getInvoiceBank } from "@/lib/config";
import type { Tables } from "@/lib/database.generated";

type InvoiceRow = Pick<Tables<"org_invoices">, "number" | "issued_at" | "concept" | "base_cents" | "vat_pct" | "vat_cents" | "total_cents" | "issuer" | "client" | "status" | "rectifies_id" | "rectifies_number" | "rectifies_issued_at" | "rect_reason">;

/** Columnas que necesita invoicePdfResponse. */
export const INVOICE_PDF_COLUMNS = "number, issued_at, concept, base_cents, vat_pct, vat_cents, total_cents, issuer, client, status, rectifies_id, rectifies_number, rectifies_issued_at, rect_reason";

/** ¿Es una factura generada por la plataforma (sin archivo subido)? */
export const isGeneratedInvoice = (i: { file_path: string | null; base_cents: number | null }) => !i.file_path && i.base_cents != null;

function readClient(v: unknown): InvoiceClient {
  const o = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const s = (k: string) => (typeof o[k] === "string" ? (o[k] as string) : "");
  return { name: s("name"), tax_id: s("tax_id"), address: s("address") };
}

/**
 * PDF de una factura generada, a partir de la fila (con la copia de los datos del emisor y del cliente de cuando se
 * emitió). Si faltan datos fiscales devuelve el motivo en lugar de un PDF incompleto.
 */
export async function invoicePdfResponse(row: InvoiceRow): Promise<{ ok: true; response: Response } | { ok: false; error: string }> {
  if (row.base_cents == null || row.vat_cents == null) return { ok: false, error: "Esta factura no tiene desglose para generar el PDF." };
  const issuer = readInvoiceIssuer(row.issuer);
  // Facturas emitidas antes de copiar los datos bancarios en el emisor (las de antes del 13/11/2026): la forma de pago
  // con los datos bancarios de ahora, para que se puedan pagar (no cambia ningún dato fiscal de la factura).
  if (!issuer.bank) issuer.bank = await getInvoiceBank().catch(() => undefined);
  const missing = issuerMissing(issuer);
  if (missing) return { ok: false, error: missing };
  const client = readClient(row.client);
  if (!client.name || !client.tax_id || !client.address) return { ok: false, error: "Faltan los datos fiscales del cliente en esta factura." };
  const bytes = await renderInvoicePdf({
    number: row.number,
    issued_at: row.issued_at,
    concept: row.concept ?? "",
    base_cents: Number(row.base_cents),
    vat_pct: Number(row.vat_pct),
    vat_cents: Number(row.vat_cents),
    total_cents: Number(row.total_cents),
    issuer,
    client,
    void: row.status === "void",
    rectifies: row.rectifies_id && row.rectifies_number && row.rectifies_issued_at ? { number: row.rectifies_number, issued_at: row.rectifies_issued_at, reason: row.rect_reason ?? "" } : null,
  });
  const name = `${row.rectifies_id ? "factura-rectificativa" : "factura"}-${row.number.replace(/[^\w.-]+/g, "_")}.pdf`;
  return {
    ok: true,
    response: new Response(Buffer.from(bytes), {
      headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${name}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
    }),
  };
}
