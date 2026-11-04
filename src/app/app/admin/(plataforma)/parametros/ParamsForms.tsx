"use client";
import { useState, useTransition } from "react";
import type { Commissions } from "@/lib/config";
import { AUDIENCE_COUNTRIES, DEFAULT_AUDIENCE_FACTORS, type PricingParams } from "@/lib/pricing";
import { saveCommissions, savePricing, type SaveResult } from "./actions";

type Msg = { ok: boolean; text: string } | null;

function useSave<T>(fn: (v: T) => Promise<SaveResult>) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const save = (v: T) =>
    start(async () => {
      const r = await fn(v);
      setMsg(r.ok ? { ok: true, text: "Guardado." } : { ok: false, text: r.error ?? "Error" });
    });
  return { pending, msg, save };
}

function NumberField<T extends object>({ v, k, label, help, step, set }: { v: T; k: keyof T & string; label: string; help: string; step?: string; set: (p: Partial<T>) => void }) {
  return (
    <div>
      <label className="label">{label}</label>
      <input type="number" step={step ?? "1"} className="input" value={Number(v[k])} onChange={(e) => set({ [k]: Number(e.target.value) } as unknown as Partial<T>)} />
      <p className="help">{help}</p>
    </div>
  );
}

export function PricingForm({ initial }: { initial: PricingParams }) {
  const [v, setV] = useState(initial);
  const set = (p: Partial<PricingParams>) => setV((x) => ({ ...x, ...p }));
  const { pending, msg, save } = useSave(savePricing);
  const example = Math.min(v.max_eur, Math.max(v.min_eur, Math.round(((100000 / 1000) * v.cpm_eur) / v.round_to_eur) * v.round_to_eur));
  return (
    <div>
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberField v={v} k="cpm_eur" label="CPM de orientación (€ por 1.000 views)" help="Views medias / 1.000 × este valor = precio sugerido." step="0.5" set={set} />
        <NumberField v={v} k="round_to_eur" label="Redondear el precio a (€)" help="Por ejemplo 5: 123 € → 125 €." set={set} />
        <NumberField v={v} k="min_eur" label="Precio mínimo por vídeo (€)" help="Nunca se sugiere menos." set={set} />
        <NumberField v={v} k="max_eur" label="Precio máximo por vídeo (€)" help="Nunca se sugiere más." set={set} />
        <NumberField v={v} k="min_videos" label="Vídeos mínimos en 30 días" help="Con menos, se usan los últimos N publicados; si no hay, el precio queda “sin verificar”." set={set} />
        <div className="grid grid-cols-2 gap-3">
          <NumberField v={v} k="creator_min_pct" label="El creador puede bajar hasta (%)" help="50 = la mitad del sugerido." set={set} />
          <NumberField v={v} k="creator_max_pct" label="y subir hasta (%)" help="200 = el doble." set={set} />
        </div>
      </div>
      <p className="mt-4 rounded-lg bg-brand-soft/60 px-3 py-2 text-sm">
        Ejemplo con estos valores: un creador con <strong>100.000 views</strong> de media y audiencia en España tendría un precio sugerido de <strong>{example} €</strong> por vídeo.
      </p>
      <div className="mt-5">
        <p className="label">Factor por país de la audiencia</p>
        <p className="help mb-3">Multiplica el precio sugerido según de dónde es la mayoría de la audiencia del creador. España = 1. Por ejemplo 0,5 = la mitad.</p>
        <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3">
          {AUDIENCE_COUNTRIES.map(([code, label]) => (
            <label key={code} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-1.5 text-sm">
              <span>{label}</span>
              <input
                type="number"
                step="0.05"
                min={0.05}
                max={5}
                className="input w-20 text-right"
                value={v.audience_factors?.[code] ?? DEFAULT_AUDIENCE_FACTORS[code] ?? 1}
                onChange={(e) => set({ audience_factors: { ...v.audience_factors, [code]: Number(e.target.value) } })}
              />
            </label>
          ))}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" onClick={() => save(v)} disabled={pending}>{pending ? "Guardando…" : "Guardar precios"}</button>
        {msg && <p className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
      </div>
    </div>
  );
}

export function CommissionsForm({ initial }: { initial: Commissions }) {
  const [v, setV] = useState(initial);
  const set = (p: Partial<Commissions>) => setV((x) => ({ ...x, ...p }));
  const { pending, msg, save } = useSave(saveCommissions);
  const budget = 1000;
  const net = budget * (1 - v.artist_pct / 100);
  return (
    <div>
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberField v={v} k="artist_pct" label="Servicio al artista (%)" help="Se descuenta de cada ingreso. Es el valor por defecto para organizaciones nuevas; cada una tiene el suyo en su ficha." step="0.5" set={set} />
        <NumberField v={v} k="creator_withdraw_pct" label="Gestión al creador al retirar (%)" help="Se descuenta cuando el creador pide su cobro, no por vídeo. Lo ve en Mi dinero antes de pedirlo." step="0.5" set={set} />
        <NumberField v={v} k="fixed_pool_pct" label="Bolsa fija (%)" help="Lo que queda de la bolsa para precios fijos (100 − bolsa bonus). Informativo: los vídeos pueden usar toda la bolsa que no esté reservada para bonus." set={set} />
        <NumberField v={v} k="bonus_pool_pct" label="Bolsa bonus (%)" help="Tope de la bolsa de cada campaña que se puede reservar para bonus. Al aprobar cada vídeo se reserva su bonus posible hasta este tope; 0 = sin bonus. Fija + bonus = 100." set={set} />
        <NumberField v={v} k="bonus_multiplier" label="Objetivo del bonus (× media)" help="Se fija al aceptar al creador: 2 = cada vídeo debe doblar la mediana de views de su cuenta vinculada a los 30 días." step="0.5" set={set} />
        <NumberField v={v} k="bonus_pct_of_price" label="Bonus (% del precio del vídeo)" help="Se fija al aceptar al creador: 30 = un vídeo de 200 € que cumple el objetivo cobra 60 € extra, cargados a la organización desde la bolsa. 0 = sin bonus." set={set} />
        <NumberField v={v} k="referral_first_pct" label="Referidos: primera campaña (%)" help="Lo que cobra quien invita sobre la primera campaña del invitado. Un solo nivel." step="0.5" set={set} />
        <NumberField v={v} k="referral_lifetime_pct" label="Referidos: de por vida (%)" help="Sobre el resto de campañas del invitado, para siempre. Lo paga Viralizamos, no el creador." step="0.5" set={set} />
      </div>
      <p className="mt-4 rounded-lg bg-brand-soft/60 px-3 py-2 text-sm">
        Ejemplo: un ingreso de <strong>1.000 €</strong> deja <strong>{Math.round(net)} €</strong> de saldo para campañas ({Math.round(budget - net)} € de servicio). Un creador que pide retirar 200 € recibe <strong>{Math.round(200 * (1 - v.creator_withdraw_pct / 100))} €</strong>. Dentro de las campañas no hay más comisiones: cada vídeo descuenta su precio.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" onClick={() => save(v)} disabled={pending}>{pending ? "Guardando…" : "Guardar comisiones"}</button>
        {msg && <p className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
      </div>
    </div>
  );
}
