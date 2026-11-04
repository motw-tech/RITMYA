import "server-only";
import { getLegal } from "@/lib/config";
import type { Payout } from "@/lib/database.types";

/**
 * Datos que debe llevar la factura del creador (#38). Los datos fiscales de Viralizamos son los del titular de la web
 * (Admin → Web → Legal: razón social, NIF y domicilio), así no hay dos sitios donde mantenerlos.
 */
export interface InvoiceData {
  to: { name: string; nif: string; address: string };
  /** Faltan datos del titular en Admin → Web → Legal. */
  incomplete: boolean;
  amount_cents: number;
  concept: string;
  reference: string;
  /** Plazo de pago estimado (si ya hay factura): 15 días desde que la recibimos. */
  due: string | null;
}

/** Referencia corta y estable del cobro (para el concepto y el nombre del archivo). */
export const payoutRef = (id: string) => `VZ-${id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;

export async function invoiceData(p: Pick<Payout, "id" | "amount_cents" | "net_cents" | "status" | "updated_at">): Promise<InvoiceData> {
  const legal = await getLegal();
  const reference = payoutRef(p.id);
  return {
    to: { name: legal.holder_name, nif: legal.holder_nif, address: legal.holder_address },
    incomplete: !legal.holder_name || !legal.holder_nif || !legal.holder_address,
    amount_cents: p.net_cents ?? p.amount_cents,
    concept: `Creación y publicación de vídeos para campañas de Viralizamos (cobro ${reference})`,
    reference,
    due: p.status === "invoice_received" && p.updated_at ? new Date(new Date(p.updated_at).getTime() + 15 * 86400000).toISOString() : null,
  };
}
