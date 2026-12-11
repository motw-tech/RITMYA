"use client";
import { useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { startTopUp } from "./pago-actions";
import { formatMoney } from "@/lib/pricing";
import { READ_ONLY_HINT, usePanel } from "../PanelContext";

const fmt = (eur: number) => formatMoney(Math.round(eur * 100));

/** Importe y botón de pago. Redsys: formulario POST a su TPV; Adyen: redirección a su página de pago. */
export function TopUpForm({ orgId, notice, minEur, maxEur, providerLabel }: { orgId: string; notice: { tone: "ok" | "danger" | "info"; text: string } | null; minEur: number; maxEur: number; providerLabel: string }) {
  const { readOnly } = usePanel();
  const [amount, setAmount] = useState<number>(1000);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();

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
      {/* Estado real del pedido al volver de la pasarela (#308). */}
      {notice && <p role="status" className={`rounded-lg px-3 py-2 text-xs ${notice.tone === "ok" ? "bg-ok/10 text-ok" : notice.tone === "danger" ? "bg-danger/10 text-danger" : "bg-foreground/[0.07] text-foreground/80"}`}>{notice.text}</p>}
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="label" htmlFor="topup-amount">Importe</label>
          <div className="flex items-center gap-2">
            <input id="topup-amount" type="number" inputMode="numeric" enterKeyHint="done" min={minEur} max={maxEur} step={50} className="input max-w-36" value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
            <span className="text-muted">€</span>
          </div>
        </div>
        <button className="btn-primary text-sm" disabled={readOnly || pending || !(amount >= minEur && amount <= maxEur)} onClick={pay}>
          <Icon name="money" size={14} /> {pending ? "Abriendo el pago…" : `Pagar ${fmt(amount || 0)}`}
        </button>
      </div>
      <p className="text-xs text-muted">
        Pago seguro con {providerLabel}. Tendrás <strong className="text-foreground/80">{fmt(Math.max(0, amount || 0))}</strong> más de saldo para campañas. Mínimo {fmt(minEur)} y máximo {fmt(maxEur)} por pago.
      </p>
      {amount > maxEur && <p role="alert" className="text-xs text-danger">El máximo por pago es {fmt(maxEur)}: para más, haz varios pagos o escríbenos.</p>}
      {amount > 0 && amount < minEur && <p role="alert" className="text-xs text-danger">El mínimo por pago es {fmt(minEur)}.</p>}
      {readOnly && <p className="text-xs text-muted">{READ_ONLY_HINT}.</p>}
      {err && <p className="text-xs text-danger">{err}</p>}
    </div>
  );
}
