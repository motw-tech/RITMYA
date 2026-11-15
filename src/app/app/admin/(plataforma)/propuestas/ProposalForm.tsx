"use client";
import { useId, useMemo, useState, useTransition } from "react";
import type { ActionState } from "@/lib/action-state";
import type { ServicePrices } from "@/lib/campaign-services";
import { FormMsg } from "@/components/app/FormMsg";
import { formatMoney, formatNumber } from "@/lib/pricing";
import { computeProposal, draftDiscount, keepSavedServicePrice, listDiscountPct, VAT_PCT, draftLines, PROPOSAL_SERVICE_KEYS, ritmyaMarginCents, serviceLine, type DiscountKind, type DraftDiscount, type ProposalDraft, type ProposalLine, type ProposalServiceKey } from "@/lib/proposals";
import { saveProposal } from "./actions";

/** Descuento tal como está en los campos (texto): «» = sin descuento. */
type DiscountField = { kind: DiscountKind; value: string };
type ExtraField = { key: number; label: string; unit: string; qty: string; discount: DiscountField };

export interface ProposalFormInitial {
  recipient_name: string;
  recipient_company: string;
  recipient_email: string;
  notes: string;
  valid_until: string;
  draft: ProposalDraft;
}

/** Número escrito a la española: «1.500,50», «1500,5», «1.000» (miles) o «12.5». Vacío → null; no válido → NaN. */
const num = (s: string): number | null => {
  let t = s.trim().replace(/\s|€|%/g, "");
  if (t === "") return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};
const toField = (d: DraftDiscount): DiscountField => (d ? { kind: d.kind, value: String(d.value) } : { kind: "pct", value: "" });
const fromField = (d: DiscountField): DraftDiscount => {
  const v = num(d.value);
  return v == null || Number.isNaN(v) ? null : { kind: d.kind, value: v };
};

function DiscountInput({ id, label, value, onChange, error }: { id: string; label: string; value: DiscountField; onChange: (v: DiscountField) => void; error?: string }) {
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <div className="flex gap-2">
        <input id={id} className="input w-28" inputMode="decimal" placeholder="0" value={value.value} onChange={(e) => onChange({ ...value, value: e.target.value })} aria-invalid={error ? true : undefined} />
        <select className="input w-20" aria-label={`${label}: en % o en €`} value={value.kind} onChange={(e) => onChange({ ...value, kind: e.target.value as DiscountKind })}>
          <option value="pct">%</option>
          <option value="eur">€</option>
        </select>
      </div>
      {error && <p className="mt-1 text-xs text-danger">{error}</p>}
    </div>
  );
}

const SERVICE_OPTIONS: { key: ProposalServiceKey | "none"; label: string }[] = [{ key: "none", label: "Sin servicio" }, ...PROPOSAL_SERVICE_KEYS.map((k) => ({ key: k, label: "" }))];

/**
 * Formulario de una propuesta comercial con el resumen calculado en vivo (mismas cuentas que el servidor:
 * src/lib/proposals.ts). Los precios de los servicios son los de Ajustes → Precios y comisiones.
 */
/** `savedLines`: las líneas guardadas (al editar, el servicio conserva su precio); `prizeCapCents`: tope de premios de Ajustes. */
export function ProposalForm({ id, initial, prices, prizePct, servicePct, savedLines = null, prizeCapCents }: { id?: string; initial: ProposalFormInitial; prices: ServicePrices; prizePct: number; servicePct: number; savedLines?: ProposalLine[] | null; prizeCapCents: number }) {
  const uid = useId();
  const [who, setWho] = useState({ name: initial.recipient_name, company: initial.recipient_company, email: initial.recipient_email });
  const [budget, setBudget] = useState(initial.draft.budget_eur != null ? String(initial.draft.budget_eur) : "");
  const [budgetDiscount, setBudgetDiscount] = useState(toField(initial.draft.budget_discount));
  const [service, setService] = useState<ProposalServiceKey | "none">(initial.draft.service);
  const [serviceDiscount, setServiceDiscount] = useState(toField(initial.draft.service_discount));
  const [extras, setExtras] = useState<ExtraField[]>(initial.draft.extras.map((x, i) => ({ key: i, label: x.label, unit: String(x.unit_eur), qty: String(x.qty), discount: toField(x.discount) })));
  const [discount, setDiscount] = useState(toField(initial.draft.discount));
  const [notes, setNotes] = useState(initial.notes);
  const [validUntil, setValidUntil] = useState(initial.valid_until);
  const [state, setState] = useState<ActionState>({});
  const [pending, start] = useTransition();
  const e = state.fieldErrors ?? {};

  const draft: ProposalDraft = useMemo(() => {
    const b = num(budget);
    return {
      budget_eur: b == null || Number.isNaN(b) ? null : b,
      budget_discount: fromField(budgetDiscount),
      service,
      service_discount: fromField(serviceDiscount),
      extras: extras.map((x) => ({ label: x.label, unit_eur: num(x.unit) ?? 0, qty: Math.max(1, Math.round(num(x.qty) ?? 1) || 1), discount: fromField(x.discount) })),
      discount: fromField(discount),
    };
  }, [budget, budgetDiscount, service, serviceDiscount, extras, discount]);
  const lines = useMemo(() => keepSavedServicePrice(draftLines(draft, prices), savedLines), [draft, prices, savedLines]);
  const general = draftDiscount(draft.discount ?? null);
  const t = useMemo(() => computeProposal(lines, general, prizePct, prizeCapCents), [lines, general, prizePct, prizeCapCents]);
  const margin = ritmyaMarginCents(t, servicePct);

  const save = () =>
    start(async () => {
      const r = await saveProposal(
        {
          recipient_name: who.name,
          recipient_company: who.company,
          recipient_email: who.email,
          budget_eur: num(budget),
          budget_discount: draft.budget_discount,
          service,
          service_discount: service === "none" ? null : draft.service_discount,
          extras: draft.extras.filter((x) => x.label.trim()),
          discount: draft.discount,
          notes,
          valid_until: validUntil,
        },
        id,
      );
      setState(r ?? {});
    });

  const addExtra = () => setExtras((xs) => [...xs, { key: Math.max(0, ...xs.map((x) => x.key)) + 1, label: "", unit: "", qty: "1", discount: { kind: "pct", value: "" } }]);
  const setExtra = (key: number, patch: Partial<ExtraField>) => setExtras((xs) => xs.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-6">
        <section className="rounded-[var(--radius-card)] border border-border bg-surface p-5">
          <h2 className="mb-4 text-sm font-semibold">Para quién</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor={`${uid}-name`}>Nombre</label>
              <input id={`${uid}-name`} className="input" value={who.name} onChange={(ev) => setWho({ ...who, name: ev.target.value })} placeholder="Laura Gómez" aria-invalid={e.recipient_name ? true : undefined} />
              {e.recipient_name && <p className="mt-1 text-xs text-danger">{e.recipient_name}</p>}
            </div>
            <div>
              <label className="label" htmlFor={`${uid}-company`}>Empresa (opcional)</label>
              <input id={`${uid}-company`} className="input" value={who.company} onChange={(ev) => setWho({ ...who, company: ev.target.value })} placeholder="Sello, distribuidora o artista" />
            </div>
            <div>
              <label className="label" htmlFor={`${uid}-email`}>Email (opcional)</label>
              <input id={`${uid}-email`} type="email" className="input" value={who.email} onChange={(ev) => setWho({ ...who, email: ev.target.value })} placeholder="laura@sello.com" aria-invalid={e.recipient_email ? true : undefined} />
              {e.recipient_email ? <p className="mt-1 text-xs text-danger">{e.recipient_email}</p> : <p className="help">Para enviarla por correo desde aquí.</p>}
            </div>
          </div>
        </section>

        <section className="rounded-[var(--radius-card)] border border-border bg-surface p-5">
          <h2 className="mb-4 text-sm font-semibold">Presupuesto de campaña</h2>
          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
            <div>
              <label className="label" htmlFor={`${uid}-budget`}>Presupuesto (€)</label>
              <input id={`${uid}-budget`} className="input" inputMode="decimal" value={budget} onChange={(ev) => setBudget(ev.target.value)} placeholder="1000" aria-invalid={e.budget_eur ? true : undefined} />
              {e.budget_eur ? <p className="mt-1 text-xs text-danger">{e.budget_eur}</p> : <p className="help">Lo que paga el artista por la campaña, con nuestro servicio dentro. El {formatNumber(prizePct)} % va a premios para los mejores creadores.</p>}
            </div>
            <DiscountInput id={`${uid}-budget-d`} label="Descuento" value={budgetDiscount} onChange={setBudgetDiscount} />
          </div>
        </section>

        <section className="rounded-[var(--radius-card)] border border-border bg-surface p-5">
          <h2 className="mb-1 text-sm font-semibold">Servicio de Ritmya</h2>
          <p className="help mb-4">Se cobra aparte del presupuesto. Precios de Ajustes → Precios y comisiones.</p>
          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
            <fieldset className="space-y-2">
              <legend className="sr-only">Servicio</legend>
              {SERVICE_OPTIONS.map((o) => {
                const line = o.key === "none" ? null : serviceLine(prices, o.key);
                return (
                  <label key={o.key} className="flex cursor-pointer items-start gap-2 text-sm">
                    <input type="radio" name={`${uid}-service`} className="mt-1" checked={service === o.key} onChange={() => setService(o.key)} />
                    <span>
                      {line ? line.label : o.label}
                      {line && <span className="ml-1 font-medium">· {formatMoney(line.unit_cents)}</span>}
                    </span>
                  </label>
                );
              })}
            </fieldset>
            {service !== "none" && <DiscountInput id={`${uid}-service-d`} label="Descuento" value={serviceDiscount} onChange={setServiceDiscount} />}
          </div>
        </section>

        <section className="rounded-[var(--radius-card)] border border-border bg-surface p-5">
          <h2 className="mb-1 text-sm font-semibold">Otros conceptos</h2>
          <p className="help mb-4">Cualquier otra cosa que quieras ofrecer, con su precio.</p>
          <div className="space-y-4">
            {extras.map((x, i) => (
              <div key={x.key} className="grid items-end gap-3 border-b border-border pb-4 sm:grid-cols-[1fr_110px_70px_auto_auto]">
                <div>
                  <label className="label" htmlFor={`${uid}-x${x.key}-label`}>Concepto</label>
                  <input id={`${uid}-x${x.key}-label`} className="input" value={x.label} onChange={(ev) => setExtra(x.key, { label: ev.target.value })} placeholder="Sesión de estrategia" />
                </div>
                <div>
                  <label className="label" htmlFor={`${uid}-x${x.key}-unit`}>Precio (€)</label>
                  <input id={`${uid}-x${x.key}-unit`} className="input" inputMode="decimal" value={x.unit} onChange={(ev) => setExtra(x.key, { unit: ev.target.value })} />
                </div>
                <div>
                  <label className="label" htmlFor={`${uid}-x${x.key}-qty`}>Uds.</label>
                  <input id={`${uid}-x${x.key}-qty`} className="input" inputMode="numeric" value={x.qty} onChange={(ev) => setExtra(x.key, { qty: ev.target.value })} />
                </div>
                <DiscountInput id={`${uid}-x${x.key}-d`} label="Descuento" value={x.discount} onChange={(d) => setExtra(x.key, { discount: d })} />
                <button type="button" className="btn-secondary" onClick={() => setExtras((xs) => xs.filter((y) => y.key !== x.key))} aria-label={`Quitar el concepto ${i + 1}`}>Quitar</button>
              </div>
            ))}
          </div>
          <button type="button" className="btn-secondary mt-3" onClick={addExtra} disabled={extras.length >= 20}>+ Añadir concepto</button>
        </section>

        <section className="rounded-[var(--radius-card)] border border-border bg-surface p-5">
          <h2 className="mb-4 text-sm font-semibold">Condiciones</h2>
          <div className="grid gap-4 sm:grid-cols-[auto_auto_1fr]">
            <DiscountInput id={`${uid}-general-d`} label="Descuento sobre el total" value={discount} onChange={setDiscount} />
            <div>
              <label className="label" htmlFor={`${uid}-valid`}>Válida hasta</label>
              <input id={`${uid}-valid`} type="date" className="input" value={validUntil} onChange={(ev) => setValidUntil(ev.target.value)} aria-invalid={e.valid_until ? true : undefined} />
              {e.valid_until && <p className="mt-1 text-xs text-danger">{e.valid_until}</p>}
            </div>
          </div>
          <div className="mt-4">
            <label className="label" htmlFor={`${uid}-notes`}>Notas (las ve el cliente)</label>
            <textarea id={`${uid}-notes`} className="input min-h-28" maxLength={4000} value={notes} onChange={(ev) => setNotes(ev.target.value)} placeholder="Forma de pago, plazos, lo que acordasteis en la llamada…" />
          </div>
        </section>
      </div>

      <aside className="xl:sticky xl:top-4 xl:self-start">
        <section className="rounded-[var(--radius-card)] border border-border bg-surface p-5" aria-live="polite">
          <h2 className="mb-3 text-sm font-semibold">Resumen</h2>
          {t.lines.length ? (
            <ul className="space-y-2 text-sm">
              {t.lines.map((l, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span className="min-w-0">
                    {l.label}
                    {l.qty > 1 && <span className="text-muted"> × {l.qty}</span>}
                    {listDiscountPct(l) != null && <span className="block text-xs text-ok">{listDiscountPct(l)} % menos que por separado ({formatMoney(l.list_cents! * l.qty)})</span>}
                    {l.discount_cents > 0 && <span className="block text-xs text-ok">−{formatMoney(l.discount_cents)} de descuento</span>}
                  </span>
                  <span className="shrink-0 tabular-nums">{formatMoney(l.total_cents)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Escribe un presupuesto o elige un servicio.</p>
          )}
          {t.discount_cents > 0 && (
            <p className="mt-3 flex justify-between border-t border-border pt-3 text-sm text-ok"><span>Descuento sobre el total</span><span className="tabular-nums">−{formatMoney(t.discount_cents)}</span></p>
          )}
          <p className="mt-3 flex items-baseline justify-between border-t border-border pt-3"><span className="text-sm font-semibold">Total</span><span className="text-lg font-semibold tabular-nums">{formatMoney(t.total_cents)} <span className="text-xs font-normal text-muted">+ IVA</span></span></p>
          <p className="flex justify-between text-xs text-muted"><span>IVA ({VAT_PCT} %)</span><span className="tabular-nums">{formatMoney(t.vat_cents)}</span></p>
          <p className="mt-1 flex items-baseline justify-between"><span className="text-sm font-semibold">Total con IVA</span><span className="text-2xl font-bold tabular-nums">{formatMoney(t.total_with_vat_cents)}</span></p>
          {t.savings_cents > 0 && <p className="text-right text-xs text-muted">Ahorra {formatMoney(t.savings_cents)} sin IVA ({[t.gross_cents > t.total_cents ? "descuentos" : null, t.lines.some((l) => l.list_saving_cents > 0) ? "pack" : null].filter(Boolean).join(" y ")})</p>}
          {t.budget_cents > 0 && (
            <dl className="mt-4 space-y-1 border-t border-border pt-3 text-xs text-muted">
              {t.views && <div className="flex justify-between gap-2"><dt>Views estimadas</dt><dd className="text-right">{formatNumber(t.views.min)} – {formatNumber(t.views.max)}</dd></div>}
              <div className="flex justify-between gap-2"><dt>Premios a creadores ({formatNumber(prizePct)} %{prizeCapCents < Number.MAX_SAFE_INTEGER ? `, hasta ${formatMoney(prizeCapCents)}` : ""})</dt><dd>{formatMoney(t.prizes_cents)}</dd></div>
            </dl>
          )}
          {t.lines.length > 0 && (
            <p className={`mt-3 rounded-md px-3 py-2 text-xs ${margin < 0 ? "bg-danger/10 text-danger" : "bg-background text-muted"}`}>
              Solo lo ves tú: a Ritmya le quedan <strong>{formatMoney(margin)}</strong> (con el {formatNumber(servicePct)} % de servicio).
              {margin < 0 && " Los descuentos superan nuestro margen."}
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" className="btn-primary" onClick={save} disabled={pending}>{pending ? "Guardando…" : id ? "Guardar cambios" : "Crear propuesta"}</button>
            <FormMsg state={state} okText="Guardado." />
          </div>
        </section>
      </aside>
    </div>
  );
}
