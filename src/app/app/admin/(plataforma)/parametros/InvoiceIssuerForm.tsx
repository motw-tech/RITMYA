"use client";
import { useId, useState, useTransition } from "react";
import type { ActionState } from "@/lib/action-state";
import { DEFAULT_VAT_PCT, formatInvoiceNumber, type InvoiceIssuer } from "@/lib/invoices";
import { FormMsg } from "@/components/app/FormMsg";
import { saveInvoiceIssuer } from "./invoice-actions";

const FIELDS: { k: keyof InvoiceIssuer; label: string; help?: string; multiline?: boolean }[] = [
  { k: "legal_name", label: "Razón social" },
  { k: "tax_id", label: "NIF/CIF", help: "Obligatorio para emitir facturas." },
  { k: "address", label: "Dirección fiscal", help: "Obligatoria. Calle, número, código postal, ciudad y país.", multiline: true },
  { k: "email", label: "Email de contacto (opcional)" },
];

/** Datos del emisor de las facturas que se generan en PDF desde la ficha de cada organización. */
export function InvoiceIssuerForm({ initial, version: initialVersion }: { initial: InvoiceIssuer; version: string | null }) {
  const id = useId();
  const [v, setV] = useState<InvoiceIssuer>(initial);
  const [version, setVersion] = useState(initialVersion);
  const [state, setState] = useState<ActionState>({});
  const [pending, start] = useTransition();
  const e = state.fieldErrors ?? {};
  const save = () =>
    start(async () => {
      const r = await saveInvoiceIssuer(v, version);
      if (r.ok && r.version !== undefined) setVersion(r.version);
      setState(r);
    });
  const year = new Date().getFullYear();
  return (
    <div>
      <div className="grid gap-4 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <div key={f.k} className={f.multiline ? "sm:col-span-2" : undefined}>
            <label className="label" htmlFor={`${id}-${f.k}`}>{f.label}</label>
            {f.multiline ? (
              <textarea id={`${id}-${f.k}`} rows={2} className="input" value={v[f.k]} onChange={(ev) => setV((x) => ({ ...x, [f.k]: ev.target.value }))} aria-invalid={e[f.k] ? true : undefined} aria-describedby={e[f.k] ? `${id}-${f.k}-err` : undefined} />
            ) : (
              <input id={`${id}-${f.k}`} className="input" value={v[f.k]} onChange={(ev) => setV((x) => ({ ...x, [f.k]: ev.target.value }))} aria-invalid={e[f.k] ? true : undefined} aria-describedby={e[f.k] ? `${id}-${f.k}-err` : undefined} />
            )}
            {e[f.k] && <p id={`${id}-${f.k}-err`} className="mt-1 text-xs text-danger">{e[f.k]}</p>}
            {f.help && <p className="help">{f.help}</p>}
          </div>
        ))}
      </div>
      <p className="help mt-3">
        Serie fija «R», correlativa por año: {formatInvoiceNumber(year, 1)}, {formatInvoiceNumber(year, 2)}… IVA {DEFAULT_VAT_PCT} % sobre la base imponible. Cada factura guarda una copia de estos datos al emitirse: cambiarlos no altera las ya emitidas.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" onClick={save} disabled={pending}>{pending ? "Guardando…" : "Guardar datos de facturación"}</button>
        <FormMsg state={state} okText="Guardado." />
      </div>
    </div>
  );
}
