"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { useUpload } from "@/components/app/creator/useUpload";
import { COUNTRIES } from "@/lib/niches";
import { attachInvoice, requestPayout, saveFiscal, type FiscalInput } from "../actions";

type Msg = { ok: boolean; text: string } | null;

export function FiscalForm({ initial }: { initial: Partial<FiscalInput> | null }) {
  const router = useRouter();
  const [v, setV] = useState<FiscalInput>({
    fiscal_name: initial?.fiscal_name ?? "",
    tax_id: initial?.tax_id ?? "",
    address: initial?.address ?? "",
    city: initial?.city ?? "",
    postal_code: initial?.postal_code ?? "",
    country: initial?.country ?? "ES",
    iban: initial?.iban ?? "",
    is_company: initial?.is_company ?? false,
    vat_registered: initial?.vat_registered ?? false,
  });
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(!initial?.tax_id);
  const set = (p: Partial<FiscalInput>) => setV((x) => ({ ...x, ...p }));

  if (!editing) {
    return (
      <div className="flex flex-wrap items-start justify-between gap-3 text-sm">
        <div>
          <p className="font-semibold">{v.fiscal_name}</p>
          <p className="text-white/60">{v.tax_id} · {v.address}, {v.postal_code} {v.city} ({v.country})</p>
          <p className="text-white/60">IBAN ···· {v.iban.slice(-4)}</p>
        </div>
        <button className="btn-secondary text-xs" onClick={() => setEditing(true)}>Editar</button>
      </div>
    );
  }

  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveFiscal(v);
          setMsg(r.ok ? { ok: true, text: "Datos guardados." } : { ok: false, text: r.error ?? "Error" });
          if (r.ok) {
            setEditing(false);
            router.refresh();
          }
        });
      }}
    >
      <div className="sm:col-span-2">
        <label className="label">¿Facturas como…?</label>
        <div className="flex gap-2">
          <button type="button" className="vz-chip" data-on={!v.is_company} onClick={() => set({ is_company: false })}>Particular / autónomo</button>
          <button type="button" className="vz-chip" data-on={!!v.is_company} onClick={() => set({ is_company: true })}>Empresa</button>
        </div>
      </div>
      <div>
        <label className="label" htmlFor="fiscal_name">{v.is_company ? "Razón social" : "Nombre y apellidos"}</label>
        <input id="fiscal_name" className="input" value={v.fiscal_name} onChange={(e) => set({ fiscal_name: e.target.value })} required />
      </div>
      <div>
        <label className="label" htmlFor="tax_id">{v.is_company ? "CIF" : "NIF / NIE / pasaporte"}</label>
        <input id="tax_id" className="input" value={v.tax_id} onChange={(e) => set({ tax_id: e.target.value.toUpperCase() })} required />
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="address">Dirección</label>
        <input id="address" className="input" value={v.address} onChange={(e) => set({ address: e.target.value })} required />
      </div>
      <div>
        <label className="label" htmlFor="city">Ciudad</label>
        <input id="city" className="input" value={v.city} onChange={(e) => set({ city: e.target.value })} required />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="postal_code">Código postal</label>
          <input id="postal_code" className="input" value={v.postal_code} onChange={(e) => set({ postal_code: e.target.value })} required />
        </div>
        <div>
          <label className="label" htmlFor="country">País</label>
          <select id="country" className="input" value={v.country} onChange={(e) => set({ country: e.target.value })}>
            {COUNTRIES.map(([c, l]) => (<option key={c} value={c}>{l}</option>))}
          </select>
        </div>
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="iban">IBAN donde quieres cobrar</label>
        <input id="iban" className="input font-mono" value={v.iban} onChange={(e) => set({ iban: e.target.value.toUpperCase() })} placeholder="ES00 0000 0000 0000 0000 0000" required />
        <p className="help">Solo lo usamos para hacerte la transferencia.</p>
      </div>
      <label className="flex items-center gap-2 text-sm text-white/70 sm:col-span-2">
        <input type="checkbox" className="accent-[var(--brand)]" checked={!!v.vat_registered} onChange={(e) => set({ vat_registered: e.target.checked })} />
        Estoy dado de alta y mis facturas llevan IVA
      </label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button className="btn-primary" disabled={pending}>{pending ? "Guardando…" : "Guardar datos"}</button>
        {initial?.tax_id && <button type="button" className="btn-ghost text-xs" onClick={() => setEditing(false)}>Cancelar</button>}
        {msg && <p className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
      </div>
    </form>
  );
}

export function RequestPayoutButton({ disabled, reason }: { disabled: boolean; reason?: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col items-end gap-1">
      <button
        className="btn-primary"
        disabled={disabled || pending}
        title={reason}
        onClick={() =>
          start(async () => {
            const r = await requestPayout();
            setMsg(r.ok ? { ok: true, text: "Cobro solicitado. Ahora sube tu factura." } : { ok: false, text: r.error ?? "Error" });
            if (r.ok) router.refresh();
          })
        }
      >
        <Icon name="money" size={16} /> {pending ? "Solicitando…" : "Pedir cobro"}
      </button>
      {(msg || reason) && <p className={`text-xs ${msg ? (msg.ok ? "text-ok" : "text-danger") : "text-white/45"}`}>{msg?.text ?? reason}</p>}
    </div>
  );
}

export function InvoiceUpload({ payoutId, userId }: { payoutId: string; userId: string }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [number, setNumber] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const { upload, error } = useUpload("privado");
  return (
    <div className="mt-3 grid gap-2 rounded-xl border border-brand/30 bg-brand/5 p-3 sm:grid-cols-[1fr_160px_auto]">
      <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-white/20 px-3 py-2 text-xs hover:border-brand/60">
        <Icon name="invoice" size={16} className="text-brand" />
        <span className="truncate">{file ? file.name : "Elegir factura (PDF o imagen)"}</span>
        <input type="file" accept="application/pdf,image/jpeg,image/png" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      <input className="input text-xs" placeholder="Nº de factura" value={number} onChange={(e) => setNumber(e.target.value)} />
      <button
        className="btn-primary text-xs"
        disabled={!file || pending}
        onClick={() =>
          start(async () => {
            if (!file) return;
            const up = await upload(file, `${userId}/facturas`, { maxMb: 20, accept: /^(application\/pdf|image\/(jpeg|png))$/, acceptText: "PDF, JPG o PNG." });
            if (!up) return;
            const r = await attachInvoice({ payout_id: payoutId, path: up.path, invoice_number: number });
            setMsg(r.ok ? { ok: true, text: "Factura recibida. Te pagamos en un máximo de 15 días." } : { ok: false, text: r.error ?? "Error" });
            if (r.ok) router.refresh();
          })
        }
      >
        {pending ? "Subiendo…" : "Subir factura"}
      </button>
      {(error || msg) && <p className={`text-xs sm:col-span-3 ${msg?.ok ? "text-ok" : "text-danger"}`}>{error ?? msg?.text}</p>}
    </div>
  );
}
