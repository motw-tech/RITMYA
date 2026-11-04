import { Suspense } from "react";
import { Panel, SectionTitle } from "@/components/app/creator/ui";
import { createClient } from "@/lib/supabase/server";
import { formatMoney } from "@/lib/pricing";
import { activeProvider, PROVIDER_LABEL, TOPUP_MAX_CENTS, TOPUP_MIN_CENTS } from "@/lib/payments";
import { TopUpForm } from "./TopUpForm";
import { formatDateTimeEs, withinDays } from "@/lib/dates";

const ORDER_STATUS: Record<string, { label: string; tone: string }> = {
  created: { label: "Sin completar", tone: "bg-white/10 text-white/60" },
  paid: { label: "Pagado", tone: "bg-ok/15 text-ok" },
  failed: { label: "Rechazado", tone: "bg-danger/15 text-danger" },
  cancelled: { label: "Cancelado", tone: "bg-white/10 text-white/60" },
  expired: { label: "Caducado", tone: "bg-white/10 text-white/60" },
};

/** «Añadir saldo» con la pasarela (#49). Sin pasarela configurada no se muestra nada (todo sigue como hoy). */
export async function TopUpSection({ orgId, servicePct }: { orgId: string; servicePct: number }) {
  const provider = activeProvider();
  if (!provider) return null;
  const supabase = await createClient();
  const { data: orders } = await supabase.from("payment_orders").select("id, order_ref, amount_cents, status, created_at, error").eq("org_id", orgId).order("created_at", { ascending: false }).limit(5);
  return (
    <Panel className="mt-6">
      <SectionTitle icon="money">Añadir saldo</SectionTitle>
      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <Suspense>
          <TopUpForm orgId={orgId} servicePct={servicePct} minEur={TOPUP_MIN_CENTS / 100} maxEur={TOPUP_MAX_CENTS / 100} providerLabel={PROVIDER_LABEL[provider]} />
        </Suspense>
        {orders?.length ? (
          <ul className="divide-y divide-white/10 text-xs">
            {orders.map((o) => {
              // Sin completar en 24 h: caducado (se marca al iniciar otro pago; aquí ya se enseña así) (#355).
              const status = o.status === "created" && !withinDays(o.created_at, 1) ? "expired" : o.status;
              return (
              <li key={o.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-white/80">Pedido {o.order_ref} · {formatMoney(o.amount_cents)}</p>
                  <p className="text-white/45">{formatDateTimeEs(o.created_at)}{(o.status === "failed" || o.status === "cancelled") && o.error ? ` · ${o.error}` : ""}</p>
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
