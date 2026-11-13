"use server";
import { requireRole } from "@/lib/auth";
import { saveConfig } from "@/lib/config-write";
import { permissionError } from "@/lib/admin-permissions";
import { parseInvoiceBank } from "@/lib/invoices";
import { isValidIban } from "@/lib/payments/sepa";
import type { SaveResult } from "./actions";

/**
 * Datos bancarios de las facturas (forma de pago por transferencia). Se copian en cada factura al emitirla: cambiarlos
 * no toca las ya emitidas. No salen en los términos.
 */
export async function saveInvoiceBank(input: unknown, version: string | null): Promise<SaveResult> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.adjust");
  if (denied) return { error: denied };
  const p = parseInvoiceBank(input, isValidIban);
  if (!p.ok) return { error: "Revisa los valores marcados.", fieldErrors: p.errors };
  const r = await saveConfig("invoice_bank", p.value, s.userId, {
    expectedUpdatedAt: version,
    description: "Datos bancarios de las facturas a organizaciones (forma de pago por transferencia)",
    revalidate: [["/app/admin/parametros", "page"]],
  });
  return r.ok ? { ok: true, version: r.updatedAt, info: "Saldrán en las facturas que se emitan desde ahora." } : { error: r.error };
}
