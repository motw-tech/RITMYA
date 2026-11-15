"use client";
import { useId, useState, useTransition } from "react";
import type { ActionState } from "@/lib/action-state";
import type { InvoiceBank } from "@/lib/invoices";
import { FormMsg } from "@/components/app/FormMsg";
import { saveInvoiceBank } from "./bank-actions";

const FIELDS: { k: keyof InvoiceBank; label: string; placeholder?: string }[] = [
  { k: "holder", label: "Titular de la cuenta" },
  { k: "iban", label: "IBAN", placeholder: "ES00 0000 0000 0000 0000 0000" },
  { k: "bic", label: "BIC/SWIFT", placeholder: "CAIXESBBXXX" },
  { k: "bank", label: "Banco" },
  { k: "bank_address", label: "Dirección de la oficina (opcional)" },
];

/** Datos bancarios de las facturas: salen en el PDF como forma de pago. Vaciar el IBAN quita el apartado. */
export function BankForm({ initial, version: initialVersion, readOnly }: { initial: InvoiceBank; version: string | null; readOnly: boolean }) {
  const id = useId();
  const [v, setV] = useState<InvoiceBank>(initial);
  const [version, setVersion] = useState(initialVersion);
  const [state, setState] = useState<ActionState>({});
  const [pending, start] = useTransition();
  const e = state.fieldErrors ?? {};
  const save = () =>
    start(async () => {
      const r = await saveInvoiceBank(v, version);
      if (r.ok && r.version !== undefined) setVersion(r.version);
      setState(r);
    });
  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <div key={f.k} className={f.k === "holder" || f.k === "bank_address" ? "sm:col-span-2" : ""}>
            <label className="label" htmlFor={`${id}-${f.k}`}>{f.label}</label>
            <input id={`${id}-${f.k}`} className="input" value={v[f.k]} placeholder={f.placeholder} disabled={readOnly} onChange={(ev) => setV((x) => ({ ...x, [f.k]: ev.target.value }))} aria-invalid={e[f.k] ? true : undefined} aria-describedby={e[f.k] ? `${id}-${f.k}-err` : undefined} />
            {e[f.k] && <p id={`${id}-${f.k}-err`} className="mt-1 text-xs text-danger">{e[f.k]}</p>}
          </div>
        ))}
      </div>
      <p className="help mt-3">Salen en cada factura como «Forma de pago: transferencia bancaria». Se copian al emitirla: cambiarlos no toca las ya emitidas. Sin IBAN, la factura sale sin ese apartado.</p>
      {!readOnly && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" className="btn-primary" onClick={save} disabled={pending}>{pending ? "Guardando…" : "Guardar datos bancarios"}</button>
          <FormMsg state={state} okText="Guardado." />
        </div>
      )}
      {readOnly && <p className="help mt-2">Cambiarlos exige el permiso «Mover dinero».</p>}
    </div>
  );
}
