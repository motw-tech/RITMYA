import { Suspense } from "react";
import { Panel, SectionTitle } from "@/components/app/creator/ui";
import { createClient } from "@/lib/supabase/server";
import { formatMoney } from "@/lib/pricing";
import { activeProvider, PROVIDER_LABEL, TOPUP_MAX_CENTS, TOPUP_MIN_CENTS } from "@/lib/payments";
import { TopUpForm } from "./TopUpForm";
import { formatDateTimeEs, withinDays } from "@/lib/dates";
import { must } from "@/lib/must";

const ORDER_STATUS: Record<string, { label: string; tone: string }> = {
  created: { label: "Sin completar", tone: "bg-white/10 text-white/60" },
  paid: { label: "Pagado", tone: "bg-ok/15 text-ok" },
  failed: { label: "Rechazado", tone: "bg-danger/15 text-danger" },
  cancelled: { label: "Cancelado", tone: "bg-white/10 text-white/60" },
  expired: { label: "Caducado", tone: "bg-white/10 text-white/60" },
};

/** Nota que pone la conciliación diaria a los pedidos sin pagar de más de 24 h (#339). */
const EXPIRED = "Caducado sin pago";

/**
 * Vuelta de la pasarela (#308): el aviso sale del estado real del pedido, no de la URL (Adyen vuelve a la misma URL
 * tanto si se paga como si se rechaza o se cancela).
 */
function returnNotice(status: string | null | undefined, hint: string | undefined, error: string | null | undefined): { tone: "ok" | "danger" | "info"; text: string } | null {
  switch (status) {
    case "paid":
      return { tone: "ok", text: "Pago recibido. El ingreso ya está en tus movimientos y te hemos avisado por email." };
    case "failed":
      return { tone: "danger", text: `El pago no se ha completado${error ? ` (${error})` : ""}. No se ha cobrado nada: puedes intentarlo de nuevo.` };
    case "cancelled":
      return { tone: "danger", text: "Este pago se canceló. No se ha cobrado nada: puedes intentarlo de nuevo." };
    case "created":
      return hint === "ko"
        ? { tone: "danger", text: "El pago no se ha completado. No se ha cobrado nada: puedes intentarlo de nuevo." }
        : { tone: "info", text: "Pendiente de confirmar: si has completado el pago, el banco nos lo confirmará en unos segundos (recarga la página). Si lo cancelaste, no se ha cobrado nada." };
    default:
      return null;
  }
}

/** «Añadir saldo» con la pasarela (#49). Sin pasarela configurada no se muestra nada (todo sigue como hoy). */
export async function TopUpSection({ orgId, servicePct, returnRef, returnHint }: { orgId: string; servicePct: number; returnRef?: string; returnHint?: string }) {
  const provider = activeProvider();
  if (!provider) return null;
  const supabase = await createClient();
  const ref = returnRef && /^[0-9A-Z]{12}$/.test(returnRef) ? returnRef : null;
  // Una lectura que falla lanza (must): no puede pasar por «sin pagos» ni ocultar el resultado de la vuelta del pago.
  const [ordersRes, returnedRes] = await Promise.all([
    supabase.from("payment_orders").select("id, order_ref, amount_cents, status, created_at, error").eq("org_id", orgId).order("created_at", { ascending: false }).limit(5),
    ref ? supabase.from("payment_orders").select("status, error").eq("org_id", orgId).eq("order_ref", ref).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ]);
  const orders = must(ordersRes, "pagos");
  const returned = must(returnedRes, "pago");
  const notice = returnNotice(returned?.status, returnHint, returned?.error);
  return (
    <Panel className="mt-6">
      <SectionTitle icon="money">Añadir saldo</SectionTitle>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Suspense>
          <TopUpForm orgId={orgId} notice={notice} servicePct={servicePct} minEur={TOPUP_MIN_CENTS / 100} maxEur={TOPUP_MAX_CENTS / 100} providerLabel={PROVIDER_LABEL[provider]} />
        </Suspense>
        {orders?.length ? (
          <ul className="divide-y divide-white/10 text-xs">
            {orders.map((o) => {
              // Sin completar en 24 h o cancelado por la conciliación diaria: caducado (#339, #355).
              const status = (o.status === "created" && !withinDays(o.created_at, 1)) || (o.status === "cancelled" && o.error === EXPIRED) ? "expired" : o.status;
              return (
              <li key={o.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-white/80">Pedido {o.order_ref} · {formatMoney(o.amount_cents)}</p>
                  <p className="text-white/45">{formatDateTimeEs(o.created_at)}{(o.status === "failed" || o.status === "cancelled") && o.error && o.error !== EXPIRED ? ` · ${o.error}` : ""}</p>
                </div>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${ORDER_STATUS[status]?.tone ?? ""}`}>{ORDER_STATUS[status]?.label ?? status}</span>
              </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-xs text-white/45">Tus pagos aparecerán aquí con su estado. El ingreso se suma al saldo en cuanto el banco confirma el pago.</p>
        )}
      </div>
    </Panel>
  );
}
