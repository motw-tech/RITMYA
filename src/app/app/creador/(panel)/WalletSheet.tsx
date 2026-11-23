import Link from "next/link";
import { Icon } from "@/components/app/icons";
import { formatMoney } from "@/lib/pricing";
import type { MoneySummary } from "@/lib/money";
import type { getPayoutState } from "@/lib/creator/payout-state";
import { payoutStatusText } from "@/lib/money";
import type { Payout } from "@/lib/database.types";
import { RequestPayoutButton } from "./dinero/MoneyForms";

const eurShort = (n: number) => `${String(n).replace(".", ",")}€`;

type State = Awaited<ReturnType<typeof getPayoutState<Payout>>>;

/**
 * Hoja de saldo de la app (diseño del 19/11/2026): saldo, pendiente y cobrado; dónde cobra (Revolut gratis, otro banco
 * con la comisión de transferencia, PayPal muy pronto) según el IBAN de sus datos de cobro; y los dos botones de cobro,
 * sin comisión y anticipado, con las mismas reglas que Mi dinero (getPayoutState). Las facturas y los movimientos, en
 * Mi dinero. El anticipado estaba solo en Mi dinero y, en la app, con el dinero de menos de 30 días el creador solo veía
 * «Cobrar» desactivado (23/11/2026).
 */
export function WalletSheet({ summary, state }: { summary: MoneySummary; state: State }) {
  const method = !state.fiscal?.iban ? null : state.revolut ? "revolut" : "bank";
  const options = [
    { key: "revolut", label: "Revolut", note: "Gratis", soon: false },
    { key: "bank", label: "Otro banco", note: formatMoney(state.bankFeeCents), soon: false },
    { key: "paypal", label: "PayPal", note: "Muy pronto", soon: true },
  ];
  return (
    <div className="space-y-4">
      <div className="text-center">
        <p className="text-sm text-muted">Saldo</p>
        <p className="text-[44px] font-extrabold leading-tight tracking-tight tabular-nums">{formatMoney(summary.available_cents)}</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="vz-app-card px-4 py-3">
          <p className="text-sm text-muted">Pendiente</p>
          <p className="text-lg font-extrabold tabular-nums">{formatMoney(summary.pending_cents + summary.awaiting_publication_cents)}</p>
        </div>
        <div className="vz-app-card px-4 py-3">
          <p className="text-sm text-muted">Cobrado</p>
          <p className="text-lg font-extrabold tabular-nums">{formatMoney(summary.paid_cents)}</p>
        </div>
      </div>

      <div>
        <p className="vz-app-kicker mb-2">Cobrar en</p>
        <ul className="vz-app-list" aria-label="Dónde cobras">
          {options.map((o) => {
            const on = method === o.key;
            return (
              <li key={o.key} className={o.soon ? "opacity-45" : ""}>
                <Link href="/app/creador/dinero#datos" className="vz-app-row" aria-disabled={o.soon || undefined} aria-current={on ? "true" : undefined}>
                  <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${on ? "border-foreground" : "border-border"}`} aria-hidden="true">
                    {on && <span className="h-2.5 w-2.5 rounded-full bg-foreground" />}
                  </span>
                  <span className="flex-1">{o.label}{on && <span className="sr-only"> (tu cuenta actual)</span>}</span>
                  <span className="text-sm font-medium text-muted">{o.note}</span>
                </Link>
              </li>
            );
          })}
        </ul>
        <p className="mt-2 px-1 text-xs text-muted">Se elige con el IBAN de tus datos de cobro: a una cuenta de Revolut la transferencia es gratis.</p>
      </div>

      <Link href="/app/creador/dinero#datos" className="vz-app-row vz-app-card">
        <span className="flex-1">Datos de cobro</span>
        {state.hasFiscal ? <span className="text-sm font-semibold text-ok">Listos</span> : <span className="text-sm font-semibold text-brand-ink">Falta</span>}
        <Icon name="chevron" size={16} className="-rotate-90 text-muted" />
      </Link>

      {state.openPayout ? (
        <Link href="/app/creador/dinero" className="vz-app-row vz-app-card">
          <span className="flex-1">Cobro en curso · {payoutStatusText(state.openPayout)}</span>
          <Icon name="chevron" size={16} className="-rotate-90 text-muted" />
        </Link>
      ) : (
        <div className="space-y-3">
          <RequestPayoutButton className="vz-app-btn w-full" disabled={!state.canRequest} reason={state.reason} hint={`Sin comisión · lo de hace más de ${state.waitDays} días · desde ${state.minText}`} label={state.canRequest ? `Cobrar ${formatMoney(state.maturedNet)} sin comisión` : "Cobrar sin comisión"} />
          <RequestPayoutButton early className="vz-app-btn w-full" disabled={!state.canEarly} reason={state.earlyReason} hint={`Cobra todo ya · ${String(state.feePct).replace(".", ",")} % de comisión · desde ${state.earlyMinText}`} label={state.canEarly ? `Cobro anticipado: ${formatMoney(state.earlyNet)}` : "Cobro anticipado"} />
        </div>
      )}
      <Link href="/app/creador/dinero" className="block text-center text-sm font-semibold text-muted underline-offset-4 hover:underline">Movimientos y facturas</Link>

      {/* Cómo funciona el cobro (los mismos textos que Mi dinero, 17/11/2026; importes de Parámetros y del Panel de creador). */}
      <div>
        <p className="vz-app-kicker mb-2">Cómo funciona el cobro</p>
        <ul className="vz-app-card space-y-3 px-4 py-4 text-sm text-foreground/80">
          <li className="flex gap-3"><Icon name="check" size={16} className="mt-0.5 shrink-0 text-brand" /><span>Necesitas un mínimo de <strong className="text-foreground">{eurShort(state.panel.payout_min_eur)}</strong> de saldo para retirar.</span></li>
          <li className="flex gap-3"><Icon name="check" size={16} className="mt-0.5 shrink-0 text-brand" /><span>Después de los {state.waitDays} días de tu publicación, puedes hacer el retiro sin comisiones. Antes de los {state.waitDays} días con un <strong className="text-foreground">{String(state.feePct).replace(".", ",")}%</strong> de comisión.</span></li>
          <li className="flex gap-3"><Icon name="check" size={16} className="mt-0.5 shrink-0 text-brand" /><span>Los retiros a cualquier cuenta bancaria que no sea de Revolut tendrán un cargo adicional de <strong className="text-foreground">{eurShort(state.com.bank_transfer_fee_eur)}</strong>.</span></li>
          <li className="flex gap-3"><Icon name="check" size={16} className="mt-0.5 shrink-0 text-brand" /><span>Puedes retirar tu dinero a través de una factura o transferencia bancaria convencional (PayPal estará disponible muy pronto).</span></li>
        </ul>
      </div>
    </div>
  );
}
