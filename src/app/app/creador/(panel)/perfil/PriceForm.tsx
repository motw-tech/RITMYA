"use client";
import { useState, useTransition } from "react";
import { savePrice } from "../../onboarding/actions";

export function PriceForm({ currentEur }: { currentEur: number | null }) {
  const [price, setPrice] = useState<number>(currentEur ?? 50);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="mt-3 flex items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await savePrice({ price_eur: Math.round(price) });
          setMsg(r.ok ? { ok: true, text: "Precio guardado." } : { ok: false, text: r.error ?? "Error" });
        });
      }}
    >
      <div>
        <label className="label" htmlFor="price">€ por vídeo</label>
        <input id="price" type="number" className="input max-w-32" min={10} step={5} value={price} onChange={(e) => setPrice(Number(e.target.value))} />
      </div>
      <button className="btn-primary" disabled={pending}>
        {pending ? "Guardando…" : "Guardar"}
      </button>
      {msg && <p className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
    </form>
  );
}
