import Link from "next/link";
import { Card } from "@/components/app/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";
import { formatMoney } from "@/lib/pricing";
import { PROVIDER_LABEL, type ProviderId } from "@/lib/payments/types";
import { waitingFor } from "@/lib/admin-labels";
import { ResolveIncident } from "./IncidenciasPagoForm";

const KIND: Record<string, string> = {
  amount_mismatch: "Importe distinto del pedido",
  not_found: "Pedido desconocido",
  bad_provider: "Pedido de otra pasarela",
  refund: "Devolución",
  chargeback: "Contracargo",
  cancellation: "Cancelación",
  favorable: "A favor (devolución fallida o contracargo revertido)",
  other: "Otra",
};

/**
 * Admin → Cobros: incidencias de la pasarela sin resolver (#309). El dinero ya se ha movido en el banco y el saldo
 * de la organización no se ha cambiado: hay que revisarlo (ajuste o devolución) y marcarlo como resuelto.
 */
export async function IncidenciasPago({ canResolve = true }: { canResolve?: boolean }) {
  const { data, error, count } = await createAdminClient().from("payment_incidents").select("*", { count: "exact" }).is("resolved_at", null).order("created_at", { ascending: false }).limit(50);
  // Si no se pueden leer, se dice: desaparecer haría creer que no hay incidencias.
  if (error) {
    reportError("lectura: incidencias de la pasarela", error);
    return (
      <Card title="Incidencias de la pasarela" className="mb-6">
        <p role="alert" className="text-sm text-danger">No se han podido leer las incidencias de la pasarela ({error.message}). Recarga la página; si sigue fallando, revisa la base de datos.</p>
      </Card>
    );
  }
  const rows = data ?? [];
  if (!rows.length) return null;
  const total = count ?? rows.length;
  const orgIds = [...new Set(rows.map((r) => r.org_id).filter((x): x is string => !!x))];
  const { data: orgs } = orgIds.length ? await createAdminClient().from("organizations").select("id, name").in("id", orgIds) : { data: [] as { id: string; name: string }[] };
  const orgName = new Map((orgs ?? []).map((o) => [o.id, o.name]));
  return (
    <Card title={`Incidencias de la pasarela (${total})`} className="mb-6">
      <p className="mb-3 text-xs text-muted">Pagos que el banco ha cobrado pero no se han podido abonar, devoluciones y contracargos. El saldo de la organización no se cambia solo: revisa cada una, haz el ajuste o la devolución que toque y márcala como resuelta.</p>
      <ul className="divide-y divide-border text-sm">
        {rows.map((r) => (
          <li key={r.id} className="grid grid-cols-1 gap-2 py-2 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
            <div className="min-w-0">
              <p className="font-semibold">
                {KIND[r.kind] ?? r.kind}
                {r.amount_cents != null ? ` · ${formatMoney(r.amount_cents)}` : ""}
                <span className="badge ml-2 bg-danger/15 text-danger">{PROVIDER_LABEL[r.provider as ProviderId] ?? r.provider}</span>
              </p>
              <p className="text-xs text-muted">
                Pedido {r.order_ref ?? "desconocido"}
                {r.org_id ? <> · <Link href={`/app/admin/artistas/${r.org_id}`} className="text-brand hover:underline">{orgName.get(r.org_id) ?? "organización"}</Link></> : ""}
                {r.provider_ref ? ` · ref. ${r.provider_ref}` : ""}
                {` · ${waitingFor(r.created_at)}`}
              </p>
              {r.detail && <p className="mt-0.5 text-xs text-muted">{r.detail}</p>}
            </div>
            {canResolve ? <ResolveIncident id={r.id} /> : <span className="text-xs text-muted">Solo puedes consultar</span>}
          </li>
        ))}
      </ul>
      {total > rows.length && <p className="mt-2 text-xs text-muted">Se muestran las {rows.length} más recientes de {total}.</p>}
    </Card>
  );
}
