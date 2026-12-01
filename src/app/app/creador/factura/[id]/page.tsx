import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { invoiceData } from "@/lib/creator/invoice";
import type { FiscalInput } from "@/lib/creator/validation";
import { PrintButton } from "./PrintButton";

export const metadata = { title: "Plantilla de factura" };

/**
 * Plantilla de factura del cobro (#38): datos del creador, de Ritmya, concepto e importe exacto. Se imprime o
 * se guarda en PDF desde el navegador; el creador pone su número de factura y la fecha.
 */
export default async function InvoiceTemplate({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireRole("creator");
  const { id } = await params;
  const supabase = await createClient();
  const [{ data: payout }, { data: creator }] = await Promise.all([
    supabase.from("payouts").select("*").eq("id", id).eq("creator_id", s.userId).maybeSingle(),
    supabase.from("creators").select("fiscal").eq("user_id", s.userId).maybeSingle(),
  ]);
  if (!payout || !["requested", "invoice_received"].includes(payout.status)) notFound();
  const d = await invoiceData(payout);
  const f = (creator?.fiscal ?? {}) as Partial<FiscalInput>;
  const amount = (d.amount_cents / 100).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: "always" });
  const blank = <span className="inline-block min-w-32 border-b border-dashed border-neutral-400">&nbsp;</span>;

  return (
    <main className="mx-auto max-w-3xl bg-white p-8 text-[14px] text-neutral-900 print:p-0">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <p className="text-sm text-neutral-600">Revisa los datos, completa el número y la fecha, y guárdala en PDF para subirla en Mi cartera.</p>
        <PrintButton />
      </div>
      <h1 className="text-2xl font-bold">FACTURA</h1>
      <div className="mt-2 grid gap-1 text-sm">
        <p>Número: {blank}</p>
        <p>Fecha: {blank}</p>
      </div>
      <div className="mt-8 grid gap-8 sm:grid-cols-2">
        <section>
          <h2 className="mb-1 text-xs font-bold uppercase tracking-wide text-neutral-500">Emisor (tú)</h2>
          <p className="font-semibold">{f.fiscal_name || blank}</p>
          <p>{f.tax_id || blank}</p>
          <p>{f.address || blank}</p>
          <p>{[f.postal_code, f.city, f.country].filter(Boolean).join(" ") || blank}</p>
        </section>
        <section>
          <h2 className="mb-1 text-xs font-bold uppercase tracking-wide text-neutral-500">Cliente</h2>
          <p className="font-semibold">{d.to.name || blank}</p>
          <p>{d.to.nif || blank}</p>
          <p>{d.to.address || blank}</p>
        </section>
      </div>
      <table className="mt-10 w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-neutral-300 text-xs uppercase tracking-wide text-neutral-500"><th scope="col" className="py-2">Concepto</th><th scope="col" className="py-2 text-right">Importe</th></tr>
        </thead>
        <tbody>
          <tr className="border-b border-neutral-200"><td className="py-3 pr-4">{d.concept}</td><td className="py-3 text-right font-semibold">{amount} €</td></tr>
        </tbody>
        <tfoot>
          <tr><td className="py-3 text-right font-bold">Total</td><td className="py-3 text-right text-lg font-bold">{amount} €</td></tr>
        </tfoot>
      </table>
      <p className="mt-6 text-xs text-neutral-600">
        Si tu factura debe llevar IVA o retención de IRPF, o tienes dudas sobre tu caso, escríbenos antes de emitirla y te confirmamos cómo hacerla.
      </p>
      <p className="mt-2 text-xs text-neutral-600">Forma de pago: transferencia a {f.iban ? `IBAN ${f.iban}` : "tu IBAN"}. Referencia del cobro: {d.reference}.</p>
    </main>
  );
}
