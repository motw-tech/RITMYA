"use client";
import { useId, useState, useTransition } from "react";
import { FormMessage } from "@/components/app/creator/FormMessage";
import { FieldError } from "@/components/app/creator/FieldError";
import { FISCAL_COUNTRIES } from "@/lib/niches";
import { cleanIban, cleanRevolutTag, ibanError, isRevolutIban, maskIban } from "@/lib/creator/fiscal";
import { FISCAL_KINDS, fiscalKindOf, type FiscalInput } from "@/lib/creator/validation";
import type { Msg } from "@/lib/creator/result";
import { saveFiscal } from "./actions";

/**
 * Datos de cobro (#99, #233): validación por campo (IBAN con dígito de control, NIF español) y, si cambia el IBAN,
 * contraseña actual. Con un cobro en curso el IBAN no se puede cambiar, salvo que la transferencia se haya devuelto
 * (`ibanReturned`): entonces se corrige y se le vuelve a pagar al nuevo. Solo cuentas con IBAN de la zona SEPA.
 */
export function FiscalForm({ initial, hasPassword, openPayout, ibanReturned = false, adminSave, bankFeeText = "2,50 €" }: { initial: Partial<FiscalInput> | null; hasPassword: boolean; /** Comisión por cobro a un banco que no es Revolut, ya formateada. */ bankFeeText?: string; openPayout: boolean; ibanReturned?: boolean; /** Admin: guarda en nombre del creador (sin contraseña ni bloqueo por cobro en curso). */ adminSave?: (v: FiscalInput) => Promise<{ ok: boolean; error?: string; field?: string; fieldErrors?: Record<string, string> }> }) {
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
    revolut_tag: initial?.revolut_tag ?? "",
    kind: fiscalKindOf(initial),
    is_company: initial?.is_company ?? false,
    vat_registered: initial?.vat_registered ?? false,
  }));
  const [v, setV] = useState<FiscalInput>(saved);
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  // Todos los campos que fallan a la vez (C12 de la auditoría de Joan), cada uno con su mensaje debajo.
  const [errors, setErrors] = useState<Record<string, string> | null>(null);
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(!initial?.tax_id);
  const set = (p: Partial<FiscalInput>) => setV((x) => ({ ...x, ...p }));
  // Todos cobran a su IBAN (17/11/2026; PayPal, próximamente). Quien solo tenía PayPal y pone su IBAN también cambia a
  // dónde se le paga: mismas garantías que cambiar el IBAN.
  const destBefore = initial?.iban || initial?.paypal_email || "";
  const ibanChanged = !!destBefore && cleanIban(v.iban) !== cleanIban(initial?.iban ?? "");
  const ibanHint = v.iban.length >= 15 ? ibanError(v.iban) : null;
  const revolut = !ibanHint && isRevolutIban(v.iban);
  // Un usuario de Revolut nuevo o distinto también cambia a dónde se paga: pide la contraseña, como el IBAN.
  const tagAfter = revolut ? cleanRevolutTag(v.revolut_tag ?? "") : "";
  const tagChanged = !!destBefore && !!tagAfter && tagAfter !== (initial?.revolut_tag ?? "");
  const destChanged = ibanChanged || tagChanged;
  const bankHint = v.iban.length >= 15 && !ibanHint ? (revolut ? "Es una cuenta de Revolut: cobras sin comisión de transferencia." : `No es una cuenta de Revolut: se descuentan ${bankFeeText} de transferencia en cada cobro (a Revolut, gratis).`) : null;
  const err = (name: string, help?: string) => (errors?.[name] ? { "aria-invalid": true, "aria-describedby": [help, `${id}-${name}-err`].filter(Boolean).join(" ") } : help ? { "aria-describedby": help } : {});

  if (!editing) {
    return (
      <div className="flex flex-wrap items-start justify-between gap-3 text-sm">
        <div>
          <p className="font-semibold">{v.fiscal_name}</p>
          <p className="text-subtle">{v.tax_id} · {v.address}, {v.postal_code} {v.city} ({v.country})</p>
          <p className="text-subtle">{v.iban ? `IBAN ${maskIban(v.iban)} · ${isRevolutIban(v.iban) ? "Revolut, sin comisión" : `otro banco, ${bankFeeText} por cobro`}${isRevolutIban(v.iban) && v.revolut_tag ? ` · @${v.revolut_tag.replace(/^@+/, "")}` : ""}` : "Falta tu IBAN (PayPal estará disponible muy pronto)."}</p>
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
          const r = adminSave ? await adminSave(v) : await saveFiscal({ ...v, password: destChanged ? password : undefined });
          setErrors(r.ok ? null : (r.fieldErrors ?? (r.field ? { [r.field]: r.error ?? "Revisa este dato." } : null)));
          setMsg(r.ok ? { ok: true, text: destChanged ? "Datos guardados. Te hemos enviado un email avisando del cambio." : "Datos guardados." } : { ok: false, text: r.error ?? "No se ha podido guardar." });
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
        <p className="help">{v.kind === "particular" ? "Como particular te pagamos por transferencia, sin factura." : "Autónomos y sociedades cobran por transferencia y nos envían su factura."}</p>
      </fieldset>
      <fieldset className="sm:col-span-2">
        <legend className="label">¿Dónde quieres cobrar?</legend>
        {/* Revolut u otro banco sale del IBAN (17/11/2026); PayPal, próximamente. */}
        <div className="flex flex-wrap gap-2">
          <span className="vz-chip" data-on={revolut}>Revolut · gratis</span>
          <span className="vz-chip" data-on={!!v.iban && !ibanHint && !revolut}>Otro banco · −{bankFeeText}</span>
          <button type="button" className="vz-chip opacity-50" disabled aria-disabled="true">PayPal · muy pronto</button>
        </div>
        <p className="help">Pon el IBAN de la cuenta donde quieres cobrar: si es de Revolut, la transferencia es gratis; si es de otro banco, se descuentan {bankFeeText} en cada cobro.</p>
      </fieldset>
      <div>
        <label className="label" htmlFor={`${id}-name`}>{v.is_company ? "Razón social" : "Nombre y apellidos"}</label>
        <input id={`${id}-name`} className="input" value={v.fiscal_name} onChange={(e) => set({ fiscal_name: e.target.value })} required autoComplete="name" {...err("fiscal_name")} />
        <FieldError id={`${id}-fiscal_name-err`} text={errors?.fiscal_name} />
      </div>
      <div>
        <label className="label" htmlFor={`${id}-tax`}>{v.is_company ? (v.country === "ES" ? "CIF" : "Identificador fiscal") : v.country === "ES" ? "NIF / NIE" : "Identificador fiscal o pasaporte"}</label>
        <input id={`${id}-tax`} className="input" value={v.tax_id} onChange={(e) => set({ tax_id: e.target.value.toUpperCase() })} required {...err("tax_id")} />
        <FieldError id={`${id}-tax_id-err`} text={errors?.tax_id} />
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor={`${id}-address`}>Dirección</label>
        <input id={`${id}-address`} className="input" value={v.address} onChange={(e) => set({ address: e.target.value })} required autoComplete="street-address" {...err("address")} />
        <FieldError id={`${id}-address-err`} text={errors?.address} />
      </div>
      <div>
        <label className="label" htmlFor={`${id}-city`}>Ciudad</label>
        <input id={`${id}-city`} className="input" value={v.city} onChange={(e) => set({ city: e.target.value })} required autoComplete="address-level2" {...err("city")} />
        <FieldError id={`${id}-city-err`} text={errors?.city} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor={`${id}-cp`}>Código postal</label>
          <input id={`${id}-cp`} className="input" value={v.postal_code} onChange={(e) => set({ postal_code: e.target.value })} required autoComplete="postal-code" {...err("postal_code")} />
          <FieldError id={`${id}-postal_code-err`} text={errors?.postal_code} />
        </div>
        <div>
          <label className="label" htmlFor={`${id}-country`}>País</label>
          <select id={`${id}-country`} className="input" value={v.country} onChange={(e) => set({ country: e.target.value as FiscalInput["country"] })} {...err("country")}>
            {FISCAL_COUNTRIES.map(([c, l]) => (<option key={c} value={c}>{l}</option>))}
          </select>
          <FieldError id={`${id}-country-err`} text={errors?.country} />
        </div>
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor={`${id}-iban`}>IBAN donde quieres cobrar</label>
        <input id={`${id}-iban`} className="input font-mono" value={v.iban} onChange={(e) => set({ iban: e.target.value.toUpperCase() })} placeholder="ES00 0000 0000 0000 0000 0000" required disabled={!adminSave && openPayout && !!destBefore} {...err("iban", `${id}-iban-help`)} />
        <FieldError id={`${id}-iban-err`} text={errors?.iban} />
        <p id={`${id}-iban-help`} className="help">
          {openPayout && destBefore
            ? `Tienes un cobro en curso: lo pagamos a ${initial?.iban ? "este IBAN" : "tu cuenta de PayPal"}. Podrás cambiarlo cuando esté pagado.`
            : ibanHint ?? bankHint ?? (ibanReturned ? "Tu banco nos devolvió la última transferencia: corrige aquí tu IBAN y te la volvemos a enviar a la cuenta nueva." : "Solo lo usamos para hacerte la transferencia. De momento solo pagamos a cuentas con IBAN de la zona SEPA (Unión Europea, Suiza, Reino Unido, Noruega…).")}
        </p>
      </div>
      {/* Usuario de Revolut (24/11/2026): con él el pago entre cuentas de Revolut es inmediato. */}
      {revolut && (
        <div className="sm:col-span-2">
          <label className="label" htmlFor={`${id}-revtag`}>Tu usuario de Revolut (opcional)</label>
          <div className="relative max-w-72">
            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-subtle" aria-hidden="true">@</span>
            <input id={`${id}-revtag`} className="input pl-7" value={(v.revolut_tag ?? "").replace(/^@+/, "")} onChange={(e) => set({ revolut_tag: e.target.value })} placeholder="tuusuario" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={40} {...err("revolut_tag", `${id}-revtag-help`)} />
          </div>
          <FieldError id={`${id}-revolut_tag-err`} text={errors?.revolut_tag} />
          <p id={`${id}-revtag-help`} className="help">Con tu @ de Revolut te pagamos al momento, de Revolut a Revolut. Lo encuentras en Revolut → tu perfil.</p>
        </div>
      )}
      {destChanged && !adminSave && (
        <div className="sm:col-span-2">
          {hasPassword ? (
            <>
              <label className="label" htmlFor={`${id}-pass`}>Tu contraseña actual (para cambiar a dónde te pagamos)</label>
              <input id={`${id}-pass`} type="password" className="input max-w-72" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" maxLength={200} {...err("password")} />
              <FieldError id={`${id}-password-err`} text={errors?.password} />
            </>
          ) : (
            <p className="help">Por seguridad, para cambiar a dónde te pagamos tienes que haber entrado hace menos de 15 minutos. Te enviaremos un email avisando del cambio.</p>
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
        {initial?.tax_id && <button type="button" className="btn-ghost text-xs" onClick={() => { setV(saved); setPassword(""); setMsg(null); setErrors(null); setEditing(false); }}>Cancelar</button>}
        <span id={`${id}-msg`}><FormMessage msg={msg} /></span>
      </div>
    </form>
  );
}
