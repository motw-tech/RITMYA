"use client";
import { useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { Icon } from "@/components/app/icons";
import { startTopUp } from "./pago-actions";

const fmt = (eur: number) => eur.toLocaleString("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 2 });

/** Importe y botón de pago. Redsys: formulario POST a su TPV; Adyen: redirección a su página de pago. */
export function TopUpForm({ orgId, servicePct, minEur, maxEur, providerLabel }: { orgId: string; servicePct: number; minEur: number; maxEur: number; providerLabel: string }) {
  const [amount, setAmount] = useState<number>(1000);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const params = useSearchParams();
  const result = params.get("pago");
  const fee = Math.round(amount * servicePct) / 100;

  const pay = () =>
    start(async () => {
      setErr(null);
      const r = await startTopUp({ org_id: orgId, amount_eur: amount });
      if (!r.ok || !r.checkout) return setErr(r.error ?? "Error");
      if (r.checkout.kind === "redirect") {
        window.location.href = r.checkout.url;
        return;
      }
      const form = document.createElement("form");
      form.method = "POST";
      form.action = r.checkout.action;
      for (const [name, value] of Object.entries(r.checkout.fields)) {
        const input = document.createElement("input");
        input.type = "hidden";
        input.name = name;
        input.value = value;
        form.appendChild(input);
      }
      document.body.appendChild(form);
      form.submit();
    });

  return (
    <div className="space-y-3 text-sm">
      {result === "ok" && <p className="rounded-lg bg-ok/10 px-3 py-2 text-xs text-ok">Pago enviado. En cuanto el banco lo confirme (normalmente en segundos) verás el ingreso en tus movimientos y te avisamos por email.</p>}
      {result === "ko" && <p className="rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger">El pago no se ha completado. No se ha cobrado nada: puedes intentarlo de nuevo.</p>}
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="label" htmlFor="topup-amount">Importe</label>
          <div className="flex items-center gap-2">
            <input id="topup-amount" type="number" min={minEur} max={maxEur} step={50} className="input max-w-36" value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
            <span className="text-white/50">€</span>
          </div>
        </div>
        <button className="btn-primary text-sm" disabled={pending || !(amount >= minEur && amount <= maxEur)} onClick={pay}>
          <Icon name="money" size={14} /> {pending ? "Abriendo el pago…" : `Pagar ${fmt(amount || 0)}`}
        </button>
      </div>
      <p className="text-xs text-white/50">
        Pago seguro con {providerLabel}. Se descuenta el {servicePct} % de servicio ({fmt(fee || 0)}): tendrás <strong className="text-white/80">{fmt(Math.max(0, (amount || 0) - fee))}</strong> de saldo para campañas. Mínimo {fmt(minEur)}.
      </p>
      {err && <p className="text-xs text-danger">{err}</p>}
    </div>
  );
}
