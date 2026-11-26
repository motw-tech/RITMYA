import Link from "next/link";
import { Icon } from "@/components/app/icons";
import { formatMoney } from "@/lib/pricing";
import type { MoneySummary } from "@/lib/money";
import type { getPayoutState } from "@/lib/creator/payout-state";
import type { Payout } from "@/lib/database.types";
import { RequestPayoutButton } from "./MoneyForms";

type State = Awaited<ReturnType<typeof getPayoutState<Payout>>>;
const eurShort = (n: number) => `${String(n).replace(".", ",")} €`;

/**
 * Parte de arriba de Mi cartera en la app (especificación de RITMYA, Mi cartera): tarjeta azul con el total y el
 * desglose, los dos botones de cobro del mismo tamaño (con confirmación que dice cuánto recibe), dónde cobra y la fila
 * de Datos de cobro. Las reglas son las de getPayoutState, las mismas que la web.
 */
export function AppWallet({ summary, state, openPayoutBlock }: { summary: MoneySummary; state: State; /** Cobro en curso (estado y factura), si lo hay. */ openPayoutBlock?: React.ReactNode }) {
  const feeText = String(state.feePct).replace(".", ",");
  return (
    <div className="space-y-4">
      <section className="vz-app-dark px-5 py-5" aria-labelledby="total-cartera">
        <div className="flex items-center justify-between gap-3">
          <p id="total-cartera" className="text-[15px] font-semibold opacity-85">Total en tu cartera</p>
          <a href="#como-funciona" className="flex h-11 w-11 items-center justify-center rounded-full border border-cream/30 text-base font-bold" aria-label="Cómo funciona el cobro">?</a>
        </div>
        <p className="text-[44px] font-extrabold leading-tight tracking-tight tabular-nums md:text-[56px]">{formatMoney(summary.available_cents)}</p>
        <dl className="vz-app-dark-box mt-3 divide-y divide-cream/15 px-4 text-sm md:grid md:grid-cols-3 md:gap-3 md:divide-y-0 md:!bg-transparent md:px-0">
          <div className="flex justify-between gap-3 py-2.5 md:flex-col md:justify-start md:gap-1 md:rounded-[14px] md:bg-navy-2 md:px-4 md:py-3"><dt className="opacity-85 md:text-xs">De campañas de hace más de {state.waitDays} días</dt><dd className="font-bold tabular-nums md:text-xl md:font-extrabold">{formatMoney(state.matured)}</dd></div>
          <div className="flex justify-between gap-3 py-2.5 md:flex-col md:justify-start md:gap-1 md:rounded-[14px] md:bg-navy-2 md:px-4 md:py-3"><dt className="opacity-85 md:text-xs">De campañas de hace menos de {state.waitDays} días</dt><dd className="font-bold tabular-nums md:text-xl md:font-extrabold">{formatMoney(state.young)}</dd></div>
          <div className="flex justify-between gap-3 py-2.5 md:flex-col md:justify-start md:gap-1 md:rounded-[14px] md:bg-navy-2 md:px-4 md:py-3"><dt className="opacity-85 md:text-xs">Ya cobrado en anteriores retiros</dt><dd className="font-bold tabular-nums md:text-xl md:font-extrabold">{formatMoney(summary.paid_cents)}</dd></div>
        </dl>
      </section>

      {state.openPayout ? (
        openPayoutBlock
      ) : (
        <div className="grid grid-cols-2 items-start gap-3">
          <RequestPayoutButton
            early
            className="vz-app-btn w-full whitespace-nowrap px-2"
            disabled={!state.canEarly}
            reason={state.earlyReason}
            label="Cobro anticipado"
            hint={`Cobra todo ya · ${feeText} % de comisión · Desde ${state.earlyMinText}`}
            confirmText={`Recibirás ${formatMoney(state.earlyNet)}`}
          />
          <RequestPayoutButton
            className="vz-app-btn w-full px-2"
            disabled={!state.canRequest}
            reason={state.reason}
            label="Sin comisión"
            hint={`Solo de las campañas de hace más de ${state.waitDays} días · Desde ${state.minText}`}
            confirmText={`Recibirás ${formatMoney(state.maturedNet)}`}
          />
        </div>
      )}

    </div>
  );
}

/** «Dónde quieres cobrar» y la fila de Datos de cobro (en la web, en la columna de la derecha). */
export function AppPayoutWhere({ state }: { state: State }) {
  const method = !state.fiscal?.iban ? null : state.revolut ? "revolut" : "bank";
  const options = [
    { key: "revolut", label: "Revolut", note: "Gratis", soon: false },
    { key: "bank", label: "Otro banco", note: `${formatMoney(state.bankFeeCents)} por cobro`, soon: false },
    { key: "paypal", label: "PayPal", note: "Muy pronto", soon: true },
  ];
  return (
    <div className="space-y-4">
      <section aria-labelledby="donde-cobrar">
        <h2 id="donde-cobrar" className="vz-app-h2 mb-2">Dónde quieres cobrar</h2>
        <ul className="vz-app-list">
          {options.map((o) => {
            const on = method === o.key;
            return (
              <li key={o.key} className={o.soon ? "opacity-45" : ""}>
                <Link href="#datos" className="vz-app-row" aria-disabled={o.soon || undefined} aria-current={on ? "true" : undefined}>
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
      </section>

      <Link href="#datos" className="vz-app-row vz-app-card">
        <span className="flex-1">Datos de cobro</span>
        {state.hasFiscal ? <span className="text-sm font-semibold text-ok">Listos</span> : <span className="text-sm font-semibold text-brand-ink">Faltan</span>}
        <Icon name="chevron" size={16} className="-rotate-90 text-muted" />
      </Link>
    </div>
  );
}

/** «Cómo funciona el cobro» de Mi cartera (reglas de la sección de negocio, importes de Parámetros). */
export function AppPayoutRules({ state }: { state: State }) {
  const feeText = String(state.feePct).replace(".", ",");
  const rules = [
    <>Para cobrar sin comisión necesitas un mínimo de <strong>{eurShort(state.panel.payout_min_eur)}</strong>, y solo cuenta el dinero de campañas de hace más de {state.waitDays} días.</>,
    <>Cobro anticipado: desde <strong>{state.earlyMinText}</strong>, cobras todo ya con un <strong>{feeText} %</strong> de comisión.</>,
    <>A una cuenta de Revolut, gratis. A otro banco, <strong>{eurShort(state.com.bank_transfer_fee_eur)}</strong> por cobro. PayPal, muy pronto.</>,
    <>Te pagamos en un máximo de 15 días{state.noInvoice ? "" : " desde tu factura"}.</>,
  ];
  return (
    <section id="como-funciona" className="vz-app-card scroll-mt-20 px-5 py-5" aria-labelledby="como-titulo">
      <h2 id="como-titulo" className="text-lg font-extrabold">Cómo funciona el cobro</h2>
      <ul className="mt-3 space-y-3 text-[15px] text-foreground/85">
        {rules.map((r, i) => (
          <li key={i} className="flex gap-3"><Icon name="check" size={18} className="mt-0.5 shrink-0 text-foreground" /><span>{r}</span></li>
        ))}
      </ul>
    </section>
  );
}
