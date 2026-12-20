import Link from "next/link";
import { Icon } from "@/components/app/icons";
import { formatMoney } from "@/lib/pricing";
import { formatDateEs } from "@/lib/dates";
import type { MoneySummary } from "@/lib/money";
import type { getPayoutState } from "@/lib/creator/payout-state";
import type { Payout } from "@/lib/database.types";
import { RequestPayoutButton } from "./MoneyForms";

type State = Awaited<ReturnType<typeof getPayoutState<Payout>>>;
const eurShort = (n: number) => `${String(n).replace(".", ",")} €`;

/**
 * Parte de arriba de Mi cartera (especificación de RITMYA, Mi cartera): tarjeta azul con el total, el desglose y, dentro,
 * los dos botones de cobro del mismo tamaño (tres líneas: nombre, condiciones y mínimo; con confirmación que dice cuánto
 * recibe). Con un cobro en curso, su bloque sustituye a los botones. Las reglas son las de getPayoutState, las mismas
 * que la web.
 */
export function AppWallet({ summary, state, bonusDay, openPayoutBlock }: { summary: MoneySummary; state: State; /** Día del bonus (Parámetros de campaña), para el desglose de lo pendiente. */ bonusDay: number; /** Cobro en curso (estado y factura), si lo hay. */ openPayoutBlock?: React.ReactNode }) {
  const feeText = String(state.feePct).replace(".", ",");
  const btn = "vz-app-btn w-full !min-h-[76px] flex-col !gap-0.5 px-2 py-2.5 text-center leading-tight";
  const nextDate = state.nextMaturesAt ? formatDateEs(state.nextMaturesAt) /* timestamptz en UTC: la fecha, en Madrid */ : null;
  // Lo pendiente y su desglose, como en la web anterior al rediseño.
  const pendingHint = [
    summary.pending_bonus_cents ? `${formatMoney(summary.pending_bonus_cents)} de bonus a ${bonusDay} días` : "",
    summary.awaiting_publication_cents ? `${formatMoney(summary.awaiting_publication_cents)} al verificar tu publicación` : "",
    summary.in_review_cents ? `${formatMoney(summary.in_review_cents)} en vídeos en revisión` : "",
    summary.bonus_possible_cents ? `hasta ${formatMoney(summary.bonus_possible_cents)} de bonus por vídeo en juego` : "",
    summary.reserved_cents ? `+ ${formatMoney(summary.reserved_cents)} reservado en tu cobro` : "",
  ].filter(Boolean).join(" · ") || "Pendiente de verificar y retenido";
  const detailRow = "flex justify-between gap-3 py-2";
  return (
    <section className="vz-app-dark px-5 py-5 md:px-6 md:py-6" aria-labelledby="total-cartera">
      <div className="flex items-center justify-between gap-3">
        <p id="total-cartera" className="text-[15px] font-semibold opacity-85 md:text-[13px]">Total en tu cartera</p>
        <a href="#como-funciona" className="flex h-11 w-11 items-center justify-center rounded-full border border-cream/30 text-base font-bold md:h-8 md:w-8 md:text-sm" aria-label="Cómo funciona el cobro">?</a>
      </div>
      <p className="text-[44px] font-extrabold leading-tight tracking-tight tabular-nums md:text-[56px]">{formatMoney(summary.available_cents)}</p>
      <dl className="mt-2 divide-y divide-cream/15 text-sm md:mt-3 md:grid md:grid-cols-3 md:gap-3 md:divide-y-0">
        <div className="flex justify-between gap-3 py-2.5 md:flex-col md:justify-start md:gap-1 md:rounded-[14px] md:bg-navy-2 md:px-4 md:py-3"><dt className="opacity-85 md:text-xs">En tu saldo desde hace {state.waitDays} días o más</dt><dd className="font-bold tabular-nums md:text-xl md:font-extrabold">{formatMoney(state.matured)}</dd></div>
        <div className="flex justify-between gap-3 py-2.5 md:flex-col md:justify-start md:gap-1 md:rounded-[14px] md:bg-navy-2 md:px-4 md:py-3"><dt className="opacity-85 md:text-xs">En tu saldo desde hace menos de {state.waitDays} días</dt><dd className="font-bold tabular-nums md:text-xl md:font-extrabold">{formatMoney(state.young)}</dd></div>
        <div className="flex justify-between gap-3 py-2.5 md:flex-col md:justify-start md:gap-1 md:rounded-[14px] md:bg-navy-2 md:px-4 md:py-3"><dt className="opacity-85 md:text-xs">Ya cobrado en anteriores retiros</dt><dd className="font-bold tabular-nums md:text-xl md:font-extrabold">{formatMoney(summary.paid_cents)}</dd></div>
      </dl>
      {state.young > 0 && nextDate && (
        <p className="mt-2 text-xs opacity-75 md:mt-3">{formatMoney(state.young)} aún no tienen {state.waitDays} días: los primeros, el {nextDate}.</p>
      )}
      {/* Retenido (AD3c, M3, L-UI1): no está en el total ni en los cobros; se explica aquí, también con un cobro en curso. */}
      {state.held > 0 && (
        <div className="mt-3 rounded-[14px] border border-cream/25 px-4 py-3 text-sm" role="note">
          <div className="flex justify-between gap-3"><span className="font-semibold">Retenido</span><span className="font-bold tabular-nums">{formatMoney(state.held)}</span></div>
          {state.heldText && <p className="mt-1 whitespace-pre-line text-xs opacity-80">{state.heldText}</p>}
        </div>
      )}

      <details className="group mt-3 rounded-[14px] border border-cream/15 md:mt-4">
        <summary className="flex min-h-11 cursor-pointer list-none [&::-webkit-details-marker]:hidden items-center justify-between gap-3 px-4 text-sm font-semibold">
          <span>Más detalle</span>
          <Icon name="chevron" size={16} className="vz-acc-icon shrink-0 opacity-75 transition" />
        </summary>
        <dl className="divide-y divide-cream/15 border-t border-cream/15 px-4 text-sm">
          <div className={detailRow}>
            <dt><span className="block opacity-85">Lo que has generado</span><span className="block text-xs opacity-65">Desde que empezaste</span></dt>
            <dd className="shrink-0 font-bold tabular-nums">{formatMoney(summary.generated_cents)}</dd>
          </div>
          <div className={detailRow}>
            <dt className="min-w-0"><span className="block opacity-85">Pendiente</span><span className="block text-xs opacity-65">{pendingHint}</span></dt>
            <dd className="shrink-0 font-bold tabular-nums">{formatMoney(summary.pending_cents + summary.awaiting_publication_cents)}</dd>
          </div>
          <div className={detailRow}>
            <dt><span className="block opacity-85">Ya pagado (neto)</span><span className="block text-xs opacity-65">{summary.requested_cents ? `${formatMoney(summary.requested_cents)} netos en proceso` : "Transferido a tu cuenta"}</span></dt>
            <dd className="shrink-0 font-bold tabular-nums">{formatMoney(summary.paid_cents)}</dd>
          </div>
        </dl>
      </details>

      {state.openPayout ? (
        <div className="mt-4 text-foreground">{openPayoutBlock}</div>
      ) : (
        <div className="mt-4 grid grid-cols-2 items-start gap-3">
          <RequestPayoutButton
            early
            dark
            className={btn}
            disabled={!state.canEarly}
            reason={state.earlyReason}
            label="Cobro anticipado"
            lines={[`Cobra todo ya · ${feeText} % de comisión`, `Desde ${state.earlyMinText}`]}
            confirmText={`Recibirás ${formatMoney(state.earlyNet)}`}
          />
          <RequestPayoutButton
            dark
            className={btn}
            disabled={!state.canRequest}
            reason={state.reason}
            label="Sin comisión"
            lines={[`Solo lo que lleva ${state.waitDays} días o más en tu saldo`, `Desde ${state.minText}`]}
            confirmText={`Recibirás ${formatMoney(state.maturedNet)}`}
          />
        </div>
      )}
    </section>
  );
}

/**
 * «Dónde quieres cobrar» y la fila de Datos de cobro (en la web, una tarjeta en la columna de la derecha). No es una
 * elección: el método marcado sale del IBAN guardado (D6), así que cada opción lleva a los datos de cobro.
 */
export function AppPayoutWhere({ state }: { state: State }) {
  const method = !state.fiscal?.iban ? null : state.revolut ? "revolut" : "bank";
  const options = [
    { key: "revolut", label: "Revolut", note: "Gratis", soon: false },
    { key: "bank", label: "Otro banco", note: `${formatMoney(state.bankFeeCents)} por cobro`, soon: false },
    { key: "paypal", label: "PayPal", note: "Muy pronto", soon: true },
  ];
  return (
    <div className="space-y-4 md:space-y-3 md:rounded-[18px] md:border md:border-border md:bg-surface md:px-5 md:py-5">
      <section aria-labelledby="donde-cobrar">
        <h2 id="donde-cobrar" className="vz-app-h2 mb-2 md:!text-[13px] md:!font-bold md:!tracking-normal">Dónde quieres cobrar</h2>
        <ul className="space-y-2">
          {options.map((o) => {
            const on = method === o.key;
            return (
              <li key={o.key} className={o.soon ? "opacity-45" : ""}>
                <Link
                  href="#datos"
                  className={`vz-app-row rounded-[14px] ${on ? "border-[1.5px] border-navy bg-cream" : "border border-border bg-surface"}`}
                  aria-disabled={o.soon || undefined}
                  aria-current={on ? "true" : undefined}
                >
                  <span className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[6px] ${on ? "bg-navy text-cream" : "border-[1.5px] border-border bg-surface"}`} aria-hidden="true">
                    {on && <Icon name="check" size={14} />}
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

      <Link href="#datos" className="vz-app-row vz-app-card md:!rounded-none md:!border-x-0 md:!border-b-0 md:!px-0 md:!pb-0">
        <span className="flex-1">Datos de cobro</span>
        {state.hasFiscal ? <span className="text-sm font-semibold text-ok">Listos</span> : <span className="text-sm font-semibold text-brand-ink">Faltan</span>}
        <Icon name="chevron" size={16} className="-rotate-90 text-muted" />
      </Link>
    </div>
  );
}

/** «Cómo funciona el cobro» de Mi cartera (reglas de la sección de negocio, importes de Parámetros), con viñetas cuadradas naranjas. */
export function AppPayoutRules({ state }: { state: State }) {
  const feeText = String(state.feePct).replace(".", ",");
  const rules = [
    <>Para cobrar sin comisión necesitas un mínimo de <strong>{eurShort(state.panel.payout_min_eur)}</strong>, y solo cuenta el dinero que lleva {state.waitDays} días o más en tu saldo (desde que te llegó, no desde la campaña).</>,
    <>Cobro anticipado: desde <strong>{state.earlyMinText}</strong>, cobras todo ya, con un <strong>{feeText} %</strong> de comisión sobre lo que aún no tiene {state.waitDays} días.</>,
    <>A una cuenta de Revolut, gratis. A otro banco, <strong>{formatMoney(state.bankFeeCents)}</strong> por cobro. PayPal, muy pronto.</>,
    <>Te pagamos en un máximo de 15 días{state.noInvoice ? "" : " desde tu factura"}.</>,
  ];
  return (
    <section id="como-funciona" className="vz-app-card scroll-mt-20 px-5 py-5" aria-labelledby="como-titulo">
      <h2 id="como-titulo" className="text-lg font-extrabold">Cómo funciona el cobro</h2>
      <ul className="mt-3 space-y-3 text-[15px] text-foreground/85">
        {rules.map((r, i) => (
          <li key={i} className="flex gap-3"><span className="mt-[0.5em] h-2 w-2 shrink-0 rounded-[2px] bg-brand" aria-hidden="true" /><span>{r}</span></li>
        ))}
      </ul>
      {!state.noInvoice && (
        <p className="mt-4 text-sm text-muted">
          ¿Dudas con la factura? En <Link href="/app/creador/ayuda" className="font-semibold text-brand-ink underline-offset-4 hover:underline">Ayuda</Link> te explicamos qué debe llevar.
        </p>
      )}
    </section>
  );
}
