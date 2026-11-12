"use server";
import { requireRole } from "@/lib/auth";
import { saveConfig } from "@/lib/config-write";
import { permissionError } from "@/lib/admin-permissions";
import { parseInvoiceIssuer } from "@/lib/invoices";
import type { SaveResult } from "./actions";

/**
 * Datos fiscales del emisor de las facturas a organizaciones (serie «R», fija). Se copian en cada factura al emitirla:
 * cambiarlos no altera las ya emitidas. Sin NIF o dirección no se puede emitir ninguna.
 */
export async function saveInvoiceIssuer(input: unknown, version: string | null): Promise<SaveResult> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "config.edit");
  if (denied) return { error: denied };
  const p = parseInvoiceIssuer(input);
  if (!p.ok) return { error: "Revisa los valores marcados.", fieldErrors: p.errors };
  const r = await saveConfig("invoice_issuer", p.value, s.userId, {
    expectedUpdatedAt: version,
    description: "Datos fiscales del emisor de las facturas a organizaciones (serie R)",
    revalidate: [["/app/admin/parametros", "page"], ["/app/admin/artistas", "layout"]],
  });
  return r.ok ? { ok: true, version: r.updatedAt, info: "Las facturas ya emitidas conservan los datos con los que se emitieron." } : { error: r.error };
}
