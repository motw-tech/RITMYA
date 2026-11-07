"use client";
import { useState, useTransition } from "react";
import { addAccountingEntry, voidAccountingEntry } from "./actions";
import { ENTRY_CATEGORIES } from "@/lib/accounting";

/** Alta de un apunte manual (ingreso o gasto fuera de la plataforma). */
export function AddEntryForm({ today }: { today: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [kind, setKind] = useState<"expense" | "income">("expense");
  return (
    <form
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const form = e.currentTarget;
        start(async () => {
          const r = await addAccountingEntry({
            entry_date: String(f.get("entry_date") ?? ""),
            kind,
            category: String(f.get("category") ?? ""),
            concept: String(f.get("concept") ?? ""),
            amount_eur: String(f.get("amount_eur") ?? "").replace(",", "."),
            entity: String(f.get("entity") ?? "es") as "es" | "llc" | "other",
            note: String(f.get("note") ?? ""),
          });
          setMsg({ ok: r.ok, text: r.ok ? r.info ?? "Apuntado." : r.error ?? "No se ha podido guardar." });
          if (r.ok) form.reset();
        });
      }}
    >
      <fieldset className="flex gap-2 sm:col-span-2 lg:col-span-3" aria-label="Tipo de apunte">
        <button type="button" className={kind === "expense" ? "btn-primary" : "btn-secondary"} onClick={() => setKind("expense")} aria-pressed={kind === "expense"}>Gasto</button>
        <button type="button" className={kind === "income" ? "btn-primary" : "btn-secondary"} onClick={() => setKind("income")} aria-pressed={kind === "income"}>Ingreso</button>
      </fieldset>
      <div>
        <label className="label" htmlFor="acc-date">Fecha</label>
        <input id="acc-date" name="entry_date" type="date" className="input" defaultValue={today} required />
      </div>
      <div>
        <label className="label" htmlFor="acc-amount">Importe (€)</label>
        <input id="acc-amount" name="amount_eur" type="number" step="0.01" min="0.01" inputMode="decimal" className="input" required />
      </div>
      <div>
        <label className="label" htmlFor="acc-entity">Sociedad</label>
        <select id="acc-entity" name="entity" className="input" defaultValue="es">
          <option value="es">Sociedad española</option>
          <option value="llc">LLC (EE. UU.)</option>
          <option value="other">Otra</option>
        </select>
      </div>
      <div>
        <label className="label" htmlFor="acc-category">Categoría</label>
        <input id="acc-category" name="category" className="input" list="acc-categories" required maxLength={60} placeholder="Diseño, gestoría…" />
        <datalist id="acc-categories">{ENTRY_CATEGORIES.map((c) => <option key={c} value={c} />)}</datalist>
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="acc-concept">Concepto</label>
        <input id="acc-concept" name="concept" className="input" required maxLength={200} placeholder="Factura del diseñador de noviembre" />
      </div>
      <div className="sm:col-span-2 lg:col-span-3">
        <label className="label" htmlFor="acc-note">Nota (opcional)</label>
        <input id="acc-note" name="note" className="input" maxLength={1000} placeholder="Nº de factura, quién lo pagó…" />
      </div>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-3">
        <button className="btn-primary" disabled={pending}>{pending ? "Guardando…" : kind === "expense" ? "Apuntar gasto" : "Apuntar ingreso"}</button>
        {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
      </div>
    </form>
  );
}

/** Anular un apunte con motivo (queda en la lista tachado). */
export function VoidEntryButton({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  if (!open) return <button type="button" className="text-xs text-danger hover:underline" onClick={() => setOpen(true)}>Anular</button>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <label className="sr-only" htmlFor={`void-${id}`}>Motivo</label>
      <input id={`void-${id}`} className="input h-8 max-w-48 text-xs" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motivo" autoFocus />
      <button type="button" className="btn-secondary px-2 py-1 text-xs" disabled={pending || reason.trim().length < 3} onClick={() => start(async () => { const r = await voidAccountingEntry({ id, reason }); if (!r.ok) setErr(r.error ?? "Error"); })}>Sí, anular</button>
      <button type="button" className="text-xs text-muted" onClick={() => setOpen(false)}>No</button>
      {err && <span role="alert" className="text-xs text-danger">{err}</span>}
    </span>
  );
}
