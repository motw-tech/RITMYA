"use client";
import { keepOnSubmit } from "@/lib/keep-form";
import Link from "next/link";
import { useActionState, useRef, useState } from "react";
import type { ArtistCampaignView } from "@/lib/artist-campaign-view";
import { APP_STEP_OF_FIELD, CampaignFields, checkSoundUrl, type AppStep, type CampaignFieldsBudget } from "@/components/app/campaign/CampaignFields";
import { createCampaignOrg, updateCampaignOrg, type CampaignFormState } from "../actions";
import { READ_ONLY_HINT, usePanel } from "../PanelContext";
import { canExtendBudget } from "@/lib/campaign-rules";
import { CampaignSummary } from "./CampaignSummary";
import type { ServicePrices } from "@/lib/campaign-services";

/** Pasos del asistente de la app (especificación de RITMYA, A_Crear). */
const APP_STEPS: { n: AppStep; title: string }[] = [
  { n: 1, title: "La canción" },
  { n: 2, title: "Qué tienen que hacer" },
  { n: 3, title: "Presupuesto y fechas" },
];

/**
 * Formulario de campaña de la organización (#144): los mismos campos que el admin (CampaignFields), sin
 * porcentajes ni estado. `mode`: "new" (propuesta nueva), "direct" (antes de publicarse: se guarda y vuelve a
 * revisión) o "request" (publicada: propuesta de cambios que Ritmya aprueba; la bolsa va por «Ampliar bolsa»).
 * `paused`: la organización está en pausa; el formulario se muestra desactivado (la acción lo rechazaría).
 * `submitBlocked`: se puede preparar pero no enviar (cuenta en revisión, plazo fiscal vencido): el motivo, junto al botón.
 * Importes en bruto (reunión del 06/11/2026): bolsa, orientación y saldo se enseñan y se escriben con el servicio de la
 * organización dentro; la acción los pasa a neto antes de guardarlos. La conversión se hace en el servidor
 * (artistCampaignView, auditoría 14/11/2026): aquí no llegan el % de servicio, el CPM ni los premios.
 */
export function OrgCampaignForm({ mode, orgId, campaign, balanceGrossCents, hasCredit = false, paused = false, submitBlocked, wizard, canBudget = true, servicePrices, app = false, budgetRequired = true }: { mode: "new" | "direct" | "request"; orgId: string; campaign?: ArtistCampaignView; balanceGrossCents: number; hasCredit?: boolean; paused?: boolean; submitBlocked?: string; wizard?: CampaignFieldsBudget["wizard"]; canBudget?: boolean; servicePrices?: ServicePrices; app?: boolean; /** Asistente: presupuesto obligatorio. En la web se puede dejar vacío (sin tope). */ budgetRequired?: boolean }) {
  const { readOnly } = usePanel();
  const off = readOnly || paused;
  const [state, action, pending] = useActionState<CampaignFormState, FormData>(mode === "new" ? createCampaignOrg : updateCampaignOrg, {});
  const back = campaign ? `/app/artista/campanas/${campaign.id}` : "/app/artista/campanas";
  // App: crear campaña en 3 pasos. Si la acción devuelve errores, se vuelve al primer paso que tenga uno.
  const formRef = useRef<HTMLFormElement>(null);
  const [step, setStep] = useState<AppStep>(1);
  const [lastState, setLastState] = useState(state);
  if (app && state !== lastState) {
    setLastState(state);
    const steps = Object.keys(state.fieldErrors ?? {}).map((k) => APP_STEP_OF_FIELD[k] ?? 3);
    if (steps.length) setStep(Math.min(...steps) as AppStep);
  }
  // Los campos del paso actual tienen que valer (obligatorios, formatos de enlace…); el primero que no, se señala.
  const stepValid = () => {
    const fields = formRef.current?.querySelectorAll<HTMLInputElement>(`[data-app-step="${step}"] :is(input, textarea, select)`) ?? [];
    for (const el of fields) {
      if (el.name === "sound_url") checkSoundUrl(el);
      if (!el.disabled && !el.checkValidity()) return el.reportValidity();
    }
    return true;
  };
  const next = () => {
    if (!stepValid()) return;
    setStep((s) => Math.min(3, s + 1) as AppStep);
    window.scrollTo({ top: 0 });
  };
  const prev = () => {
    setStep((s) => Math.max(1, s - 1) as AppStep);
    window.scrollTo({ top: 0 });
  };
  // Web de escritorio: volver a un paso anterior desde la columna de pasos (hacia delante solo con «Siguiente»).
  const goTo = (n: AppStep) => {
    if (n >= step) return;
    setStep(n);
    window.scrollTo({ top: 0 });
  };
  if (app) {
    const cur = APP_STEPS[step - 1];
    // App y móvil: una columna con la barra de progreso arriba. Web de escritorio (md:): columna de pasos a la
    // izquierda y el formulario en el centro. El resumen solo desde lg: (`hidden lg:block`): entre lg y xl, debajo de los
    // pasos; desde xl, a la derecha. En la app, el móvil y entre md y lg no se ve.
    return (
      <form ref={formRef} noValidate onSubmit={(e) => { if (step < 3 || !stepValid()) { e.preventDefault(); if (step < 3) next(); return; } keepOnSubmit(action)(e); }} className="md:grid md:grid-cols-[190px_minmax(0,1fr)] md:items-start md:gap-x-8 md:gap-y-4 lg:grid-rows-[auto_1fr] xl:grid-cols-[210px_minmax(0,1fr)_270px] xl:grid-rows-none" aria-describedby="campaign-form-help">
        <nav className="hidden md:sticky md:top-6 md:col-start-1 md:row-start-1 md:block" aria-label="Pasos">
          <ol className="grid gap-1">
            {APP_STEPS.map((s) => {
              const done = s.n < step;
              const current = s.n === step;
              const inner = (
                <>
                  <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-bold tabular-nums ${done || current ? "bg-brand text-on-brand" : "border border-border text-navy"}`}>{s.n}</span>
                  <span>{s.title}</span>
                </>
              );
              const row = "flex min-h-11 w-full items-center gap-3 rounded-[12px] px-3 py-2 text-left text-[14px] font-semibold";
              return (
                <li key={s.n}>
                  {done ? (
                    <button type="button" onClick={() => goTo(s.n)} className={`${row} text-navy transition hover:bg-foreground/[0.05]`} aria-label={`Volver al paso ${s.n}: ${s.title}`}>{inner}</button>
                  ) : (
                    <div className={`${row} ${current ? "bg-navy text-cream" : "text-foreground"}`} aria-current={current ? "step" : undefined}>{inner}</div>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
        <aside className="hidden lg:sticky lg:top-6 lg:col-start-1 lg:row-start-2 lg:block xl:col-start-3 xl:row-start-1" aria-label="Resumen de la campaña">
          <CampaignSummary formRef={formRef} prices={servicePrices} showFee={canBudget} />
        </aside>
        <div className="grid min-w-0 gap-4 md:col-start-2 md:row-start-1 md:grid-cols-2 lg:row-span-2 xl:row-span-1">
        <div className="md:col-span-2">
          <p className="text-xs font-semibold text-muted">Paso {step} de 3</p>
          <h2 className="vz-app-h2 mt-0.5">{cur.title}</h2>
          <div className="mt-3 grid grid-cols-3 gap-1.5 md:hidden" role="progressbar" aria-label="Progreso" aria-valuemin={1} aria-valuemax={3} aria-valuenow={step} aria-valuetext={`Paso ${step} de 3: ${cur.title}`}>
            {APP_STEPS.map((s) => <span key={s.n} className={`h-1.5 rounded-full ${s.n <= step ? "bg-brand" : "bg-foreground/10"}`} />)}
          </div>
        </div>
        {paused && <p role="status" className="text-sm text-warn md:col-span-2">Tu organización está en pausa: no se pueden proponer ni cambiar campañas hasta que Ritmya la reactive.</p>}
        <fieldset disabled={off || pending} className="contents">
          <input type="hidden" name="org_id" value={orgId} />
          {!canBudget && <input type="hidden" name="budget_eur" value="" />}
          <CampaignFields
            orgId={orgId}
            appStep={step}
            budgetRequired={budgetRequired}
            budget={!canBudget ? { editable: false, note: "El presupuesto reserva saldo de la organización: lo fija el responsable. Pídeselo si la campaña lo necesita." } : { editable: true, balanceCents: balanceGrossCents, balanceLabel: hasCredit ? "tu saldo libre más el crédito permitido" : "tu saldo libre", wizard }}
            artist
            cpm={{ editable: false }}
            errors={state.fieldErrors}
            services={!canBudget ? { editable: false, prices: servicePrices, note: "Los servicios los contrata el responsable de la organización." } : { editable: true, prices: servicePrices }}
          />
        </fieldset>
        {step === 3 && <p id="campaign-form-help" className="text-xs text-muted md:col-span-2">Al enviarla, Ritmya la revisa antes de publicarla. Los creadores no la ven hasta entonces. Te avisamos por email.</p>}
        {step === 3 && submitBlocked && <p role="status" className="text-sm text-warn md:col-span-2">{submitBlocked}</p>}
        {state.error && <p role="alert" className="text-sm text-danger md:col-span-2">{state.error}</p>}
        {state.ok && <p role="status" className="text-sm text-ok md:col-span-2">{state.info ?? "Enviada."}</p>}
        {readOnly && <p className="text-xs text-muted md:col-span-2">{READ_ONLY_HINT}.</p>}
        {/* Botones fijos abajo, encima del menú de la app (--vz-tabbar, AppShell). En la web, a todo el ancho del formulario. */}
        <div className="sticky bottom-[calc(var(--vz-tabbar,0px)+1.75rem)] z-30 -mx-1 grid grid-cols-[auto_1fr] gap-2 rounded-[18px] border border-border bg-surface p-2 shadow-sm md:col-span-2 md:mx-0 md:flex md:items-center md:justify-between">
          {step > 1 ? <button type="button" onClick={prev} className="vz-app-btn-ghost px-5">Atrás</button> : <Link href={back} className="vz-app-btn-ghost px-5">Cancelar</Link>}
          {/* Claves distintas: sin ellas React reutiliza el mismo <button> y, al pasar al paso 3 dentro del clic en
              «Siguiente», el navegador lo trata ya como submit y envía la campaña sin pasar por el paso 3 (05/12/2026). */}
          {step < 3 ? (
            <button key="next" type="button" onClick={next} className="vz-app-btn md:min-w-48">Siguiente</button>
          ) : (
            <button key="submit" type="submit" className="vz-app-btn md:min-w-48" disabled={off || pending || !!submitBlocked} aria-busy={pending}>{pending ? "Enviando…" : "Enviar a Ritmya"}</button>
          )}
        </div>
        </div>
      </form>
    );
  }
  return (
    <form onSubmit={keepOnSubmit(action)} className="grid gap-4 sm:grid-cols-2" aria-describedby="campaign-form-help">
      {paused && <p role="status" className="text-sm text-warn sm:col-span-2">Tu organización está en pausa: no se pueden proponer ni cambiar campañas hasta que Ritmya la reactive.</p>}
      <fieldset disabled={off || pending} className="contents">
        <input type="hidden" name="org_id" value={orgId} />
        {campaign && <input type="hidden" name="id" value={campaign.id} />}
        {/* Un miembro no toca la bolsa: se envía la actual para que no cambie. */}
        {!canBudget && mode !== "request" && <input type="hidden" name="budget_eur" value={campaign?.budget_cents != null ? String(campaign.budget_cents / 100) : ""} />}
        <CampaignFields
          orgId={orgId}
          v={campaign}
          budget={
            mode === "request"
              ? {
                  editable: false,
                  // Sin bolsa no hay nada que ampliar (canExtendBudget): no se remite a «Ampliar bolsa».
                  note: campaign?.budget_cents == null ? (canExtendBudget(campaign?.status ?? "approved", null) ?? undefined) : "El presupuesto de una campaña publicada lo amplía el responsable desde la campaña con «Ampliar presupuesto» (se descuenta de tu saldo libre).",
                }
              : !canBudget
                ? { editable: false, note: "El presupuesto reserva saldo de la organización: lo fija o lo cambia el responsable. Pídeselo si la campaña lo necesita." }
                : { editable: true, balanceCents: balanceGrossCents, balanceLabel: hasCredit ? "tu saldo libre más el crédito permitido" : "tu saldo libre" }
          }
          artist
          // El CPM lo fija Ritmya al revisar la campaña (reunión del 07/11/2026), no el artista.
          cpm={{ editable: false, note: "Cada creador propone su precio y tú decides a quién aceptas." }}
          errors={state.fieldErrors}
          // Servicios de Ritmya con cuota fija (reunión del 06/11/2026): se contratan al enviar la campaña y se cobran al
          // publicarla. Publicada ya no se cambian; los contrata el responsable (como la bolsa).
          services={
            mode === "request"
              ? { editable: false, note: "Los servicios se contratan al enviar la campaña: una vez publicada no se cambian. Si necesitas otro, escríbenos." }
              : !canBudget
                ? { editable: false, prices: servicePrices, note: "Los servicios se cobran a vuestro saldo: los contrata o los cambia el responsable de la organización." }
                : { editable: true, prices: servicePrices }
          }
        />
        {mode === "request" && (
          <div className="sm:col-span-2">
            <label className="label" htmlFor="change_note">Nota para Ritmya (opcional)</label>
            <textarea className="input min-h-16" id="change_note" name="change_note" maxLength={1000} placeholder="Por qué cambiáis esto, desde cuándo…" />
          </div>
        )}
      </fieldset>
      <p id="campaign-form-help" className="text-xs text-muted sm:col-span-2">
        {mode === "new"
          ? "Al enviarla, Ritmya la revisa (brief, presupuesto y fechas) antes de publicarla. Los creadores no la ven hasta entonces. Te avisamos por email."
          : mode === "direct"
            ? "Al guardar, la campaña vuelve a revisión de Ritmya antes de publicarse."
            : "Los cambios se aplican cuando Ritmya los aprueba; mientras, los creadores ven la versión actual. Si ya había una propuesta pendiente, esta la sustituye."}
      </p>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button className="btn-primary min-h-11" disabled={off || pending || !!submitBlocked} aria-busy={pending}>{pending ? "Enviando…" : mode === "new" ? "Enviar a Ritmya" : mode === "direct" ? "Guardar y enviar a revisión" : "Enviar cambios a Ritmya"}</button>
        <Link href={back} className="btn-ghost min-h-11">Cancelar</Link>
        {readOnly && <p className="text-xs text-muted">{READ_ONLY_HINT}.</p>}
        {state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
        {state.ok && <p role="status" className="text-sm text-ok">{state.info ?? "Guardado."}</p>}
      </div>
    </form>
  );
}
