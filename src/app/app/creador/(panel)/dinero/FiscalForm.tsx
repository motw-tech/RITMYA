"use client";
import { useId, useState, useTransition } from "react";
import { FormMessage } from "@/components/app/creator/FormMessage";
import { FISCAL_COUNTRIES } from "@/lib/niches";
import { cleanIban, ibanError, maskIban } from "@/lib/creator/fiscal";
import { FISCAL_KINDS, fiscalKindOf, type FiscalInput } from "@/lib/creator/validation";
import type { Msg } from "@/lib/creator/result";
import { saveFiscal } from "./actions";

/**
 * Datos de cobro (#99, #233): validación por campo (IBAN con dígito de control, NIF español) y, si cambia el IBAN,
 * contraseña actual. Con un cobro en curso el IBAN no se puede cambiar, salvo que la transferencia se haya devuelto
 * (`ibanReturned`): entonces se corrige y se le vuelve a pagar al nuevo. Solo cuentas con IBAN de la zona SEPA.
 */
export function FiscalForm({ initial, hasPassword, openPayout, ibanReturned = false, adminSave }: { initial: Partial<FiscalInput> | null; hasPassword: boolean; openPayout: boolean; ibanReturned?: boolean; /** Admin: guarda en nombre del creador (sin contraseña ni bloqueo por cobro en curso). */ adminSave?: (v: FiscalInput) => Promise<{ ok: boolean; error?: string; field?: string }> }) {
  const id = useId();
  // Lo último guardado: «Cancelar» vuelve a esto y descarta lo que se estaba editando.
  const [saved, setSaved] = useState<FiscalInput>(() => ({
    fiscal_name: initial?.fiscal_name ?? "",
    tax_id: initial?.tax_id ?? "",
    address: initial?.address ?? "",
    city: initial?.city ?? "",
    postal_code: initial?.postal_code ?? "",
    country: (FISCAL_COUNTRIES.some(([c]) => c === initial?.country) ? initial?.country : "ES") as FiscalInput["country"],
    iban: initial?.iban ?? "",
    paypal_email: initial?.paypal_email ?? "",
    kind: fiscalKindOf(initial),
    is_company: initial?.is_company ?? false,
    vat_registered: initial?.vat_registered ?? false,
  }));
  const [v, setV] = useState<FiscalInput>(saved);
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [field, setField] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(!initial?.tax_id);
  const set = (p: Partial<FiscalInput>) => setV((x) => ({ ...x, ...p }));
  const paypal = v.kind === "particular";
  const ibanChanged = paypal ? !!(initial?.paypal_email || initial?.iban) && (v.paypal_email ?? "").trim().toLowerCase() !== (initial?.paypal_email ?? "") : !!initial?.iban && cleanIban(v.iban) !== cleanIban(initial.iban);
  const ibanHint = v.iban.length >= 15 ? ibanError(v.iban) : null;
  const err = (name: string) => (field === name && msg && !msg.ok ? { "aria-invalid": true, "aria-describedby": `${id}-msg` } : {});

  if (!editing) {
    return (
      <div className="flex flex-wrap items-start justify-between gap-3 text-sm">
        <div>
          <p className="font-semibold">{v.fiscal_name}</p>
          <p className="text-subtle">{v.tax_id} · {v.address}, {v.postal_code} {v.city} ({v.country})</p>
          <p className="text-subtle">{paypal ? `PayPal ${v.paypal_email}` : `IBAN ${maskIban(v.iban)}`}</p>
          <FormMessage msg={msg} className="mt-1 text-xs" />
        </div>
        <button type="button" className="btn-secondary text-xs" onClick={() => { setMsg(null); setEditing(true); }}>Editar</button>
      </div>
    );
  }

  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = adminSave ? await adminSave(v) : await saveFiscal({ ...v, password: ibanChanged ? password : undefined });
          setField(r.ok ? null : (r.field ?? null));
          setMsg(r.ok ? { ok: true, text: ibanChanged ? "Datos guardados. Te hemos enviado un email avisando del cambio de IBAN." : "Datos guardados." } : { ok: false, text: r.error ?? "No se ha podido guardar." });
          if (r.ok) {
            setSaved(v);
            setPassword("");
            setEditing(false);
          }
        });
      }}
    >
      <fieldset className="sm:col-span-2">
        <legend className="label">¿Cómo cobras?</legend>
        <div className="flex flex-wrap gap-2">
          {FISCAL_KINDS.map(([k, label]) => (
            <button key={k} type="button" className="vz-chip" data-on={v.kind === k} aria-pressed={v.kind === k} onClick={() => set({ kind: k, is_company: k === "empresa", vat_registered: k === "autonomo" })}>{label}</button>
          ))}
        </div>
        <p className="help">{paypal ? "Como particular te pagamos por PayPal, sin factura." : "Autónomos y sociedades cobran por transferencia y nos envían su factura."}</p>
      </fieldset>
      <div>
        <label className="label" htmlFor={`${id}-name`}>{v.is_company ? "Razón social" : "Nombre y apellidos"}</label>
        <input id={`${id}-name`} className="input" value={v.fiscal_name} onChange={(e) => set({ fiscal_name: e.target.value })} required autoComplete="name" {...err("fiscal_name")} />
      </div>
      <div>
        <label className="label" htmlFor={`${id}-tax`}>{v.is_company ? (v.country === "ES" ? "CIF" : "Identificador fiscal") : v.country === "ES" ? "NIF / NIE" : "Identificador fiscal o pasaporte"}</label>
        <input id={`${id}-tax`} className="input" value={v.tax_id} onChange={(e) => set({ tax_id: e.target.value.toUpperCase() })} required {...err("tax_id")} />
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor={`${id}-address`}>Dirección</label>
        <input id={`${id}-address`} className="input" value={v.address} onChange={(e) => set({ address: e.target.value })} required autoComplete="street-address" {...err("address")} />
      </div>
      <div>
        <label className="label" htmlFor={`${id}-city`}>Ciudad</label>
        <input id={`${id}-city`} className="input" value={v.city} onChange={(e) => set({ city: e.target.value })} required autoComplete="address-level2" {...err("city")} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor={`${id}-cp`}>Código postal</label>
          <input id={`${id}-cp`} className="input" value={v.postal_code} onChange={(e) => set({ postal_code: e.target.value })} required autoComplete="postal-code" {...err("postal_code")} />
        </div>
        <div>
          <label className="label" htmlFor={`${id}-country`}>País</label>
          <select id={`${id}-country`} className="input" value={v.country} onChange={(e) => set({ country: e.target.value as FiscalInput["country"] })} {...err("country")}>
            {FISCAL_COUNTRIES.map(([c, l]) => (<option key={c} value={c}>{l}</option>))}
          </select>
        </div>
      </div>
      {paypal ? (
      <div className="sm:col-span-2">
        <label className="label" htmlFor={`${id}-paypal`}>Email de tu cuenta de PayPal</label>
        <input id={`${id}-paypal`} type="email" className="input" value={v.paypal_email ?? ""} onChange={(e) => set({ paypal_email: e.target.value })} placeholder="tu@correo.com" required autoComplete="email" disabled={!adminSave && openPayout && !!initial?.paypal_email} {...err("paypal_email")} />
        <p className="help">{openPayout && initial?.paypal_email ? "Tienes un cobro en curso: lo pagamos a esta cuenta de PayPal. Podrás cambiarla cuando esté pagado." : "Te enviamos el dinero a esta cuenta de PayPal."}</p>
      </div>
      ) : (
      <div className="sm:col-span-2">
        <label className="label" htmlFor={`${id}-iban`}>IBAN donde quieres cobrar</label>
        <input id={`${id}-iban`} className="input font-mono" value={v.iban} onChange={(e) => set({ iban: e.target.value.toUpperCase() })} placeholder="ES00 0000 0000 0000 0000 0000" required disabled={!adminSave && openPayout && !!initial?.iban} aria-describedby={`${id}-iban-help`} {...err("iban")} />
        <p id={`${id}-iban-help`} className="help">
          {openPayout && initial?.iban
            ? "Tienes un cobro en curso: lo pagamos a este IBAN. Podrás cambiarlo cuando esté pagado."
            : ibanHint ?? (ibanReturned ? "Tu banco nos devolvió la última transferencia: corrige aquí tu IBAN y te la volvemos a enviar a la cuenta nueva." : "Solo lo usamos para hacerte la transferencia. De momento solo pagamos a cuentas con IBAN de la zona SEPA (Unión Europea, Suiza, Reino Unido, Noruega…).")}
        </p>
      </div>
      )}
      {ibanChanged && !adminSave && (
        <div className="sm:col-span-2">
          {hasPassword ? (
            <>
              <label className="label" htmlFor={`${id}-pass`}>Tu contraseña actual (para cambiar el IBAN)</label>
              <input id={`${id}-pass`} type="password" className="input max-w-72" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" maxLength={200} {...err("password")} />
            </>
          ) : (
            <p className="help">Por seguridad, para cambiar el IBAN tienes que haber entrado hace menos de 15 minutos. Te enviaremos un email avisando del cambio.</p>
          )}
        </div>
      )}
      {/* La casilla manda (11/11/2026): un particular nunca factura con IVA; autónomos y empresas lo eligen. */}
      {v.kind !== "particular" && (
        <label className="flex items-center gap-2 text-sm text-foreground/80 sm:col-span-2">
          <input type="checkbox" className="accent-[var(--brand)]" checked={!!v.vat_registered} onChange={(e) => set({ vat_registered: e.target.checked })} />
          Estoy dado de alta y mis facturas llevan IVA o retención
        </label>
      )}
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button className="btn-primary" disabled={pending}>{pending ? "Guardando…" : "Guardar datos"}</button>
        {initial?.tax_id && <button type="button" className="btn-ghost text-xs" onClick={() => { setV(saved); setPassword(""); setMsg(null); setField(null); setEditing(false); }}>Cancelar</button>}
        <span id={`${id}-msg`}><FormMessage msg={msg} /></span>
      </div>
    </form>
  );
}
