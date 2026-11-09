import { Card } from "@/components/app/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatMoney } from "@/lib/pricing";
import { formatIban, isValidIban, sepaDebtorFromEnv } from "@/lib/payments/sepa";
import { adyenPayoutsConfig } from "@/lib/payments/adyen-payouts";
import { RemesaActions, RemesaForm, type RemesaRow } from "./RemesaForms";
import { formatDateEs } from "@/lib/dates";
import { fetchAll, inChunks } from "@/lib/paginate";
import { must } from "@/lib/must";

const BATCH_STATUS: Record<string, { label: string; tone: string }> = {
  generated: { label: "Generada · sin enviar al banco", tone: "bg-border text-muted" },
  sent: { label: "Enviada al banco · sin confirmar", tone: "bg-warn/15 text-warn" },
  confirmed: { label: "Pagada", tone: "bg-ok/15 text-ok" },
  cancelled: { label: "Anulada", tone: "bg-border text-muted" },
};

/** Últimos 4 caracteres a la vista (IBAN, NIF) para quien no paga cobros: sabe de quién es sin ver el dato entero. */
const lastFour = (v: string) => (v ? `···${v.replace(/\s+/g, "").slice(-4)}` : "");

/**
 * Admin → Cobros: pagar los cobros con factura recibida en una remesa SEPA (#56), con titular, IBAN y NIF a la vista.
 * `canPay` («Pagar cobros», lo que exige cada acción de remesa-actions): sin él se ve la lista con IBAN y NIF
 * enmascarados y sin acciones.
 */
export async function Remesas({ canPay }: { canPay: boolean }) {
  const admin = createAdminClient();
  // Sin cuenta pagadora (SEPA_DEBTOR_*) no hay remesas: los cobros se pagan a mano uno a uno y el bloque no se enseña,
  // salvo que quede alguna remesa generada sin confirmar o anular.
  if (!sepaDebtorFromEnv()) {
    const { count, error } = await admin.from("payout_batches").select("id", { count: "exact", head: true }).eq("status", "generated");
    if (error) throw new Error(error.message);
    if (!count) return null;
  }
  // Libres = con factura recibida y fuera de cualquier remesa (una remesa anulada los libera). Los que tienen una
  // transferencia de Adyen se muestran, pero no se pueden remesar (#294).
  // Los que tienen un pago pendiente de aprobación tampoco (E1): se muestran sin poder elegirlos.
  // Todas las filas (paginando con orden total) y los creadores por lotes de 200 ids; si algo falla, lanza.
  // Remesas: las 10 últimas y, además, todas las abiertas (generadas o enviadas al banco sin confirmar), para que
  // ninguna quede sin confirmar o anular por salir de la lista.
  const [payouts, batchesRes, openBatchesRes, approvals] = await Promise.all([
    fetchAll((from, to) => admin.from("payouts").select("id, creator_id, net_cents, amount_cents, invoice_number, batch_id, transfer_provider_ref").eq("status", "invoice_received").is("batch_id", null).order("requested_at").order("id").range(from, to)),
    admin.from("payout_batches").select("id, reference, status, sent_at, execution_date, total_cents, payouts_count, created_at").order("created_at", { ascending: false }).limit(10),
    admin.from("payout_batches").select("id, reference, status, sent_at, execution_date, total_cents, payouts_count, created_at").eq("status", "generated").order("created_at", { ascending: false }),
    fetchAll((from, to) => admin.from("money_approvals").select("id, payload").eq("status", "pending").in("kind", ["payout_paid", "payout_adyen"]).order("id").range(from, to)),
  ]);
  const recent = must(batchesRes, "remesas") ?? [];
  const open = must(openBatchesRes, "remesas abiertas") ?? [];
  const batches = [...open, ...recent.filter((b) => !open.some((o) => o.id === b.id))].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const awaiting = new Set(approvals.map((a) => String((a.payload as { id?: unknown } | null)?.id ?? "")));
  const free = payouts;
  const creators = await inChunks(free.map((p) => p.creator_id), (ids) => admin.from("creators").select("user_id, display_name, fiscal").in("user_id", ids));
  const creatorById = new Map(creators.map((x) => [x.user_id, x]));
  const rows: RemesaRow[] = free.map((p) => {
    const c = creatorById.get(p.creator_id);
    const f = (c?.fiscal ?? {}) as { fiscal_name?: string; tax_id?: string; iban?: string };
    const net = p.net_cents ?? p.amount_cents;
    return { id: p.id, creator: c?.display_name ?? p.creator_id.slice(0, 8), holder: f.fiscal_name ?? "—", iban: f.iban ? (canPay ? formatIban(f.iban) : lastFour(f.iban)) : "", ibanOk: isValidIban(f.iban), taxId: canPay ? (f.tax_id ?? "") : lastFour(f.tax_id ?? ""), net: formatMoney(net), netCents: net, invoice: p.invoice_number, adyenRef: p.transfer_provider_ref, approvalPending: awaiting.has(p.id) };
  });
  const debtor = sepaDebtorFromEnv();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date());

  return (
    <Card title="Remesa SEPA de cobros" className="mb-6">
      <p className="mb-3 text-xs text-muted">
        Cobros con la factura recibida, listos para pagar. Genera el fichero SEPA (pain.001), súbelo a la banca online de {debtor ? `la cuenta ${formatIban(debtor.iban)}` : "Ritmya"} y, cuando el banco lo ejecute, confirma la remesa: los cobros pasan a pagados con la referencia de la remesa y avisamos a cada creador.
      </p>
      {!canPay && <p className="mb-3 text-xs text-muted">Solo puedes consultar: generar, enviar, confirmar o anular remesas y pagar con Adyen exige el permiso «Pagar cobros». IBAN y NIF se muestran enmascarados.</p>}
      {rows.length ? <RemesaForm rows={rows} defaultDate={today} sepaReady={!!debtor} adyen={!!adyenPayoutsConfig()} canPay={canPay} /> : <p className="text-sm text-muted">No hay cobros con factura recibida pendientes de pagar.</p>}
      {batches?.length ? (
        <div className="mt-5 border-t border-border pt-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Remesas abiertas y últimas</p>
          <ul className="divide-y divide-border text-xs">
            {batches.map((b) => {
              const st = b.status === "generated" && b.sent_at ? "sent" : b.status;
              return (
              <li key={b.id} className="grid grid-cols-1 gap-2 py-2 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
                <div>
                  <span className="font-semibold">{b.reference}</span> · {b.payouts_count} cobro(s) · {formatMoney(Number(b.total_cents))} · ejecución {formatDateEs(b.execution_date)}
                  <span className={`badge ml-2 ${BATCH_STATUS[st]?.tone ?? ""}`}>{BATCH_STATUS[st]?.label ?? b.status}</span>
                </div>
                {canPay && <RemesaActions id={b.id} status={b.status} sent={!!b.sent_at} />}
              </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}
