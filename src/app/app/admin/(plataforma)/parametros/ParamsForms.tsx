"use client";
import Link from "next/link";
import { useId, useState, useTransition } from "react";
import type { Commissions } from "@/lib/config";
import { AUDIENCE_COUNTRIES, DEFAULT_AUDIENCE_FACTORS, formatEur, type PricingParams } from "@/lib/pricing";
import type { ActionState } from "@/lib/action-state";
import type { RecomputePlan } from "@/lib/price-recompute";
import { FormMsg } from "@/components/app/FormMsg";
import { ConfirmButton } from "@/components/app/ConfirmButton";
import { previewRecompute, remeasureTikTokBatch, saveCommissions, savePricing, startRecompute, type SaveResult } from "./actions";

/** Los campos se editan como texto y se convierten al guardar: vaciar uno no envía 0 (#167). */
type Draft<T> = { [K in keyof T]: T[K] extends number ? string : T[K] };
const toDraft = <T extends object>(v: T) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === "number" ? String(x) : x])) as Draft<T>;
const toNumber = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")));
const fromDraft = <T extends object>(d: Draft<T>) => Object.fromEntries(Object.entries(d).map(([k, x]) => [k, typeof x === "string" ? toNumber(x) : x]));

/** Guardado con la versión leída: si otra persona guardó antes, se rechaza (#174). */
function useSave(fn: (v: unknown, version: string | null) => Promise<SaveResult>, initialVersion: string | null) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<ActionState>({});
  const [version, setVersion] = useState(initialVersion);
  const save = (v: unknown) =>
    start(async () => {
      const r = await fn(v, version);
      if (r.ok && r.version !== undefined) setVersion(r.version);
      setState(r);
    });
  return { pending, state, save };
}

function NumberField<T extends object>({ v, k, label, help, step, set, error }: { v: Draft<T>; k: keyof T & string; label: string; help: string; step?: string; set: (p: Partial<Draft<T>>) => void; error?: string }) {
  const id = useId();
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <input id={id} type="number" step={step ?? "1"} className="input" value={String(v[k] ?? "")} onChange={(e) => set({ [k]: e.target.value } as Partial<Draft<T>>)} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-err` : undefined} />
      {error && <p id={`${id}-err`} className="mt-1 text-xs text-danger">{error}</p>}
      <p className="help">{help}</p>
    </div>
  );
}

export function PricingForm({ initial, version }: { initial: PricingParams; version: string | null }) {
  const [v, setV] = useState(() => toDraft({ ...initial, audience_factors: undefined as never }) as Draft<PricingParams>);
  const [factors, setFactors] = useState<Record<string, string>>(() => Object.fromEntries(AUDIENCE_COUNTRIES.map(([c]) => [c, String(initial.audience_factors?.[c] ?? DEFAULT_AUDIENCE_FACTORS[c] ?? 1)])));
  const set = (p: Partial<Draft<PricingParams>>) => setV((x) => ({ ...x, ...p }));
  const { pending, state, save } = useSave(savePricing, version);
  const e = state.fieldErrors ?? {};
  const n = (k: keyof PricingParams) => Number(v[k]) || 0;
  // Mismo cálculo que suggestedPriceCents (pricing.ts): mediana / 1.000 × CPM × factor del país, redondeo y límites.
  const esFactor = Number(String(factors.ES ?? "1").replace(",", ".")) || 0;
  const example = n("round_to_eur") ? Math.min(n("max_eur"), Math.max(n("min_eur"), Math.round(((100000 / 1000) * n("cpm_eur") * esFactor) / n("round_to_eur")) * n("round_to_eur"))) : 0;
  return (
    <div>
      <p className="mb-4 rounded-lg border border-border px-3 py-2 text-sm">
        <strong>Desde el 19/11</strong>, lo que puede pedir un creador en una campaña <strong>no sale de aquí</strong>: sale de su mediana de views (30 días) y del formato, con la tabla de tramos (lip sync, un 10 % más barato que baile; fotos, un 20 %). El artista negocia dentro de ese rango y de la bolsa se descuenta lo acordado. Estos valores solo dan el <strong>sugerido de referencia</strong>: el que se ve en la ficha de cada creador y en su perfil, el de las campañas antiguas sin CPM y el de la calculadora de la web.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberField v={v} k="cpm_eur" label="CPM del sugerido de referencia (€ por 1.000 views)" help="Mediana de views / 1.000 × este valor × factor del país = sugerido de referencia. No mueve los rangos de las campañas." step="0.5" set={set} error={e.cpm_eur} />
        <NumberField v={v} k="round_to_eur" label="Redondear el sugerido a (€)" help="Por ejemplo 5: 123 € → 125 €." set={set} error={e.round_to_eur} />
        <NumberField v={v} k="min_eur" label="Sugerido mínimo por vídeo (€)" help="El sugerido de referencia nunca baja de aquí." set={set} error={e.min_eur} />
        <NumberField v={v} k="max_eur" label="Sugerido máximo por vídeo (€)" help="El sugerido de referencia nunca pasa de aquí." set={set} error={e.max_eur} />
        <NumberField v={v} k="min_videos" label="Vídeos mínimos en 30 días" help="Para la mediana (vídeos con canción y sin publicidad). Con menos, se usan los últimos N publicados; si no hay, queda «sin verificar». También cuenta para los rangos por tramos." set={set} error={e.min_videos} />
        <div className="grid grid-cols-2 gap-3">
          <NumberField v={v} k="creator_min_pct" label="El creador puede bajar hasta (%)" help="Solo campañas antiguas sin CPM: 40 = el 40 % de su sugerido." set={set} error={e.creator_min_pct} />
          <NumberField v={v} k="creator_max_pct" label="y subir hasta (%)" help="Solo campañas antiguas sin CPM: 140 = el 140 % de su sugerido." set={set} error={e.creator_max_pct} />
        </div>
      </div>
      <fieldset className="mt-5">
        <legend className="label">CPM por formato (€ por 1.000 views)</legend>
        <p className="help mb-3">Se guardan en cada campaña al publicarla (Ritmya los puede cambiar en cada una) y marcan qué formatos admite. Desde el 19/11 <strong>ya no cambian el precio</strong>: el rango del creador sale de la tabla de tramos de su formato, igual en todas las campañas. El artista no los ve.</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <NumberField v={v} k="cpm_photo_trend" label="Fotos" help="Por defecto 0,70." step="0.01" set={set} error={e.cpm_photo_trend} />
          <NumberField v={v} k="cpm_lipsync" label="Lip sync" help="Por defecto 0,80." step="0.01" set={set} error={e.cpm_lipsync} />
          <NumberField v={v} k="cpm_dance_trend" label="Baile" help="Por defecto 0,90." step="0.01" set={set} error={e.cpm_dance_trend} />
        </div>
      </fieldset>
      <p className="mt-4 rounded-lg bg-brand-soft/60 px-3 py-2 text-sm">
        Ejemplo con estos valores: un creador con una mediana de <strong>100.000 views</strong> y audiencia en España (factor {String(factors.ES ?? "1")}) tendría un sugerido de referencia de <strong>{example} €</strong> por vídeo (en las campañas, su rango sale de la tabla de tramos).
      </p>
      <p className="help">Cambiar «bajar hasta» y «subir hasta» afecta a quienes ya tienen un precio fijado en su perfil: la vista previa de abajo dice cuántos quedarían fuera.</p>
      <fieldset className="mt-5">
        <legend className="label">Factor por país de la audiencia</legend>
        <p className="help mb-3">Multiplica el sugerido de referencia según de dónde es la mayoría de la audiencia del creador. España = 1; 0,5 = la mitad. Desde el 19/11 están todos a 1 y los rangos por tramos no lo usan.</p>
        <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3">
          {AUDIENCE_COUNTRIES.map(([code, label]) => (
            <label key={code} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-1.5 text-sm">
              <span>{label}</span>
              <input type="number" step="0.05" min={0.05} max={5} className="input w-20 text-right" value={factors[code]} onChange={(ev) => setFactors((f) => ({ ...f, [code]: ev.target.value }))} aria-invalid={e[`audience_factors.${code}`] ? true : undefined} />
            </label>
          ))}
        </div>
        {Object.keys(e).some((k) => k.startsWith("audience_factors")) && <p className="mt-1 text-xs text-danger">Revisa los factores por país: entre 0,05 y 5.</p>}
      </fieldset>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" onClick={() => save({ ...fromDraft(v), audience_factors: Object.fromEntries(Object.entries(factors).map(([k, x]) => [k, toNumber(x)])) })} disabled={pending}>{pending ? "Guardando…" : "Guardar precios"}</button>
        <FormMsg state={state} okText="Guardado." />
      </div>
    </div>
  );
}

export function CommissionsForm({ initial, version }: { initial: Commissions; version: string | null }) {
  const [v, setV] = useState(() => toDraft(initial));
  const set = (p: Partial<Draft<Commissions>>) => setV((x) => ({ ...x, ...p }));
  const { pending, state, save } = useSave(saveCommissions, version);
  const e = state.fieldErrors ?? {};
  const budget = 1000;
  const net = budget * (1 - (Number(v.artist_pct) || 0) / 100);
  return (
    <div>
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberField v={v} k="artist_pct" label="Servicio al artista (% del total)" help="% del total que pone el artista (1.000 € → 200 € para Ritmya); se descuenta de cada ingreso. El artista ve los precios por vídeo con este % dentro, igual que su saldo (el creador propone 100 € → el artista ve 125 € con un 20 %). Valor por defecto para organizaciones nuevas; cada una tiene el suyo en su ficha." step="any" set={set} error={e.artist_pct} />
        <NumberField v={v} k="creator_fee_pct" label="Comisión al creador (%)" help="Se descuenta de lo que cobra el creador: propone 100 €, la bolsa paga 100 € y le llegan 90 €. Vale para las propuestas nuevas (cada una conserva la suya)." step="0.5" set={set} error={e.creator_fee_pct} />
        <NumberField v={v} k="creator_markup_pct" label="Sobreprecio sobre el precio del creador (%)" help="Sistema anterior (06/11): la bolsa paga lo que pide el creador + este %. Desde el 11/11 es 0 y se usa la comisión al creador: déjalo en 0. Vale para las propuestas nuevas." step="0.5" set={set} error={e.creator_markup_pct} />
        <NumberField v={v} k="payout_wait_days" label="Días para cobrar sin comisión" help="El dinero de un vídeo se cobra entero cuando lleva estos días en el saldo del creador." step="1" set={set} error={e.payout_wait_days} />
        <NumberField v={v} k="early_payout_pct" label="Cobro anticipado (%)" help="Si el creador cobra antes de esos días, se descuenta este % solo de lo que aún no los ha cumplido." step="0.5" set={set} error={e.early_payout_pct} />
        <NumberField v={v} k="early_payout_min_eur" label="Mínimo del cobro anticipado (€)" help="El cobro anticipado solo se puede pedir con al menos estos euros (17/11: 100 €). El cobro sin comisión sigue con el mínimo de Admin → Panel de creador." step="1" set={set} error={e.early_payout_min_eur} />
        <NumberField v={v} k="bank_transfer_fee_eur" label="Transferencia a otro banco (€)" help="Se descuenta de cada cobro que se paga a un IBAN que no es de Revolut (17/11: 2,5 €). A Revolut, gratis. PayPal, próximamente." step="0.5" set={set} error={e.bank_transfer_fee_eur} />
        <NumberField v={v} k="prize_pool_pct" label="Bolsa de premios (%)" help="% del presupuesto total de cada campaña (lo que paga el artista, con el servicio dentro) reservado para premiar al top 3 del ranking (views al terminar la campaña frente a la media de cada creador). El resto paga los vídeos. 0 = sin premios. Vale para las campañas que se creen desde ahora." step="0.5" set={set} error={e.prize_pool_pct} />
        <NumberField v={v} k="prize_pool_max_eur" label="Tope de la bolsa de premios (€)" help="Como mucho estos euros de premios por campaña, aunque el % dé más (5 % de 5.000 € = 250 € → 150 €). El reparto mantiene su proporción (75 / 45 / 30 €). 0 = sin tope. Se aplica también al cambiar el presupuesto de una campaña sin repartir." step="1" set={set} error={e.prize_pool_max_eur} />
        <NumberField v={v} k="prize_first_pct" label="Premio del 1.º (% del total)" help="Del presupuesto total de la campaña. 1.º + 2.º + 3.º = bolsa de premios." step="0.5" set={set} error={e.prize_first_pct} />
        <NumberField v={v} k="prize_second_pct" label="Premio del 2.º (% del total)" help="No puede ser mayor que el del 1.º." step="0.5" set={set} error={e.prize_second_pct} />
        <NumberField v={v} k="prize_third_pct" label="Premio del 3.º (% del total)" help="No puede ser mayor que el del 2.º. 0 = solo premian los dos primeros." step="0.5" set={set} error={e.prize_third_pct} />
        <NumberField v={v} k="referral_creator_pct" label="Referidos de creadores (%)" help="Lo que cobra quien invita sobre lo que cobra cada invitado (neto, tras su comisión) en sus primeras campañas, para sus primeros invitados. Lo paga Ritmya, no el creador." step="0.5" set={set} error={e.referral_creator_pct} />
        <NumberField v={v} k="referral_creator_first_n" label="Referidos de creadores: invitados con ese %" help="Los primeros invitados (por fecha de alta). 12/11: 5." step="1" set={set} error={e.referral_creator_first_n} />
        <NumberField v={v} k="referral_creator_campaigns" label="Referidos de creadores: campañas de cada invitado" help="Sus primeras campañas en las que cobra. 12/11: 3. 0 = sin límite." step="1" set={set} error={e.referral_creator_campaigns} />
        <NumberField v={v} k="referral_creator_top_pct" label="Referidos de creadores, a partir del siguiente invitado (%)" help="Del invitado n.º 6 en adelante (con 5 arriba): % de lo que cobren. 12/11: 5 %." step="0.5" set={set} error={e.referral_creator_top_pct} />
        <NumberField v={v} k="referral_creator_top_campaigns" label="…y en cuántas campañas suyas" help="Sus primeras campañas en las que cobra. 12/11: 3. 0 = sin límite." step="1" set={set} error={e.referral_creator_top_campaigns} />
        <NumberField v={v} k="referral_artist_pct_1" label="Referidos de artistas: primer tramo (%)" help="% de cada ingreso de la cuenta de artista invitada, abonado al saldo de quien la trajo. 12/11: 10 % los meses 1–3." step="0.5" set={set} error={e.referral_artist_pct_1} />
        <NumberField v={v} k="referral_artist_months_1" label="…hasta el mes" help="Desde su alta. 12/11: 3." step="1" set={set} error={e.referral_artist_months_1} />
        <NumberField v={v} k="referral_artist_pct_2" label="Referidos de artistas: segundo tramo (%)" help="12/11: 5 % los meses 4–6." step="0.5" set={set} error={e.referral_artist_pct_2} />
        <NumberField v={v} k="referral_artist_months_2" label="…hasta el mes" help="12/11: 6." step="1" set={set} error={e.referral_artist_months_2} />
        <NumberField v={v} k="referral_artist_pct_3" label="Referidos de artistas: tercer tramo (%)" help="12/11: 2,5 % los meses 7–12. Después, nada." step="0.5" set={set} error={e.referral_artist_pct_3} />
        <NumberField v={v} k="referral_artist_months_3" label="…hasta el mes" help="12/11: 12." step="1" set={set} error={e.referral_artist_months_3} />
      </div>
      <p className="mt-4 rounded-lg bg-brand-soft/60 px-3 py-2 text-sm">
        Ejemplo: en una campaña de <strong>1.000 €</strong> (con un servicio del {Number(v.artist_pct) || 0} %), {Math.round(1000 * (1 - (Number(v.artist_pct) || 0) / 100) - 10 * (Number(v.prize_pool_pct) || 0))} € pagan vídeos y {Math.round(10 * (Number(v.prize_pool_pct) || 0))} € son premios ({Math.round(10 * (Number(v.prize_first_pct) || 0))} €, {Math.round(10 * (Number(v.prize_second_pct) || 0))} € y {Math.round(10 * (Number(v.prize_third_pct) || 0))} €).
        {" "}Un ingreso de <strong>1.000 €</strong> deja <strong>{Math.round(net)} €</strong> de saldo para campañas ({Math.round(budget - net)} € de servicio). Un creador que propone 100 € por vídeo le cuesta a la bolsa <strong>{Math.round(100 * (1 + (Number(v.creator_markup_pct) || 0) / 100))} €</strong>, el artista lo ve a <strong>{(Math.round(10000 * (1 + (Number(v.creator_markup_pct) || 0) / 100) * (1 + (Number(v.artist_pct) || 0) / 100)) / 100).toLocaleString("es-ES")} €</strong> y al creador le llegan <strong>{(Math.round(100 * (100 - (Number(v.creator_fee_pct) || 0)) / 100 * 100) / 100).toLocaleString("es-ES")} €</strong>. Si cobra 200 € antes de {Number(v.payout_wait_days) || 0} días recibe <strong>{Math.round(200 * (1 - (Number(v.early_payout_pct) || 0) / 100))} €</strong>; después, 200 € (el anticipado, solo desde {Number(v.early_payout_min_eur) || 0} €). A Revolut, gratis; a otro banco, {(Number(v.bank_transfer_fee_eur) || 0).toLocaleString("es-ES")} € menos por cobro.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <ConfirmButton label="Guardar comisiones" className="btn-primary" pending={pending} confirmLabel="Sí, guardar" effect="Desde ahora: el sobreprecio y la comisión al creador se aplican a las propuestas nuevas, el plazo y el cobro anticipado a los cobros que se pidan, los referidos a las ganancias nuevas y la bolsa de premios y su reparto a las campañas que se creen (las existentes conservan los suyos). El servicio al artista solo es el de las organizaciones nuevas (cada una conserva el suyo). Si cambias el servicio, el sobreprecio, la comisión al creador, el cobro, los referidos o la bolsa de premios, que salen en los términos, se publica una versión nueva y creadores y artistas tendrán que aceptarlos de nuevo. Queda registrado con el valor anterior." onConfirm={() => save(fromDraft(v))} />
        <FormMsg state={state} okText="Guardado." />
      </div>
    </div>
  );
}

/**
 * Volver a medir todas las cuentas de TikTok (16/11/2026): con Chartex y la regla vigente (30 días, vídeos con canción y
 * sin publicidad). Va por tandas hasta terminar; se puede repetir (p. ej. cada 3 meses).
 */
export function RemeasurePanel() {
  const [pending, start] = useTransition();
  const [progress, setProgress] = useState<{ measured: number; failed: { handle: string; error: string }[]; total: number | null; done: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = () =>
    start(async () => {
      setError(null);
      let cursor: string | null = null;
      let measured = 0;
      const failed: { handle: string; error: string }[] = [];
      let total: number | null = null;
      for (let guard = 0; guard < 500; guard++) {
        const r = await remeasureTikTokBatch(cursor);
        if (!r.ok) {
          setError(r.error ?? "Error");
          break;
        }
        measured += r.measured ?? 0;
        failed.push(...(r.failed ?? []));
        total = r.total ?? total;
        setProgress({ measured, failed: [...failed], total, done: !!r.done });
        if (r.done || !r.next) break;
        cursor = r.next;
      }
    });
  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted">Vuelve a leer con Chartex todas las cuentas de TikTok con la regla de ahora (últimos 30 días, solo vídeos con canción y sin publicidad). Cambia la mediana y con ella el rango por tramos de cada creador en las campañas y su sugerido de referencia; también trae su foto de TikTok si no ha subido una suya. Tarda unos segundos por cuenta; no cierres la página hasta que termine.</p>
      <ConfirmButton label="Volver a medir todas" className="btn-primary text-xs" pending={pending} confirmLabel="Sí, volver a medir" effect="Se vuelven a leer todas las cuentas de TikTok y cambian la mediana, el rango por tramos y el sugerido de cada creador (se respetan los sugeridos fijados a mano y las fotos que haya subido el creador)." onConfirm={run} />
      {progress && (
        <div className="rounded-lg border border-border p-3 text-xs" role="status">
          <p>{progress.done ? "Terminado" : "Midiendo…"}: <strong>{progress.measured}</strong> medidas{progress.total != null ? ` de ${progress.total}` : ""}{progress.failed.length ? ` · ${progress.failed.length} no se han podido leer` : ""}.</p>
          {progress.failed.length > 0 && <ul className="mt-2 list-disc pl-4 text-muted">{progress.failed.slice(0, 30).map((f, i) => <li key={i}>@{f.handle}: {f.error}</li>)}</ul>}
        </div>
      )}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}

/** Recalcular los sugeridos de todos los creadores, con vista previa (#179). */
export function RecomputePanel() {
  const [plan, setPlan] = useState<RecomputePlan | null>(null);
  const [state, setState] = useState<ActionState>({});
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted">Al guardar los precios, los creadores que ya existen conservan su sugerido de referencia. Mira primero cuántos cambiarían y luego recalcula todos (los fijados a mano se respetan). No toca los rangos por tramos de las campañas: esos cambian al volver a medir las cuentas.</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-secondary text-xs" disabled={pending} onClick={() => start(async () => { const r = await previewRecompute(); if (r.ok && r.plan) { setPlan(r.plan); setState({}); } else setState({ error: r.error }); })}>
          {pending && !plan ? "Calculando…" : "Ver cuántos cambiarían"}
        </button>
        {plan && (
          <ConfirmButton label="Recalcular todos" className="btn-primary text-xs" pending={pending} confirmLabel="Sí, recalcular" effect={`Se actualiza el sugerido calculado de ${plan.changed} creador(es)${plan.changedButManual ? ` (${plan.changedButManual} con sugerido manual: no cambia lo que ven)` : ""}.`} onConfirm={() => start(async () => setState(await startRecompute()))} />
        )}
      </div>
      {plan && (
        <div className="rounded-lg border border-border p-3 text-xs" role="status">
          <p>
            <strong>{plan.changed}</strong> de {plan.total} creadores cambiarían de sugerido · {plan.outdated} calculados con parámetros anteriores · <strong className={plan.outOfBounds ? "text-warn" : ""}>{plan.outOfBounds}</strong> con un precio fijado fuera de los límites actuales (bajar/subir hasta).
          </p>
          {plan.sample.length > 0 && (
            <ul className="mt-2 space-y-0.5">
              {plan.sample.map((x) => (
                <li key={x.id}><Link href={`/app/admin/creadores/${x.id}`} className="text-brand hover:underline">{x.name}</Link>: {formatEur(x.from)} → {formatEur(x.to)}{x.manual ? " (tiene sugerido manual)" : ""}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      <FormMsg state={state} okText="" />
    </div>
  );
}
