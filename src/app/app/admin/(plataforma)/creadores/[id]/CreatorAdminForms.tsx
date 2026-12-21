"use client";
import { useActionState, useState } from "react";
import { keepOnSubmit } from "@/lib/keep-form";
import type { AccountStatus as AccStatus, CreatorAccount, ReviewStatus } from "@/lib/database.types";
import { AUDIENCE_COUNTRIES, formatEur } from "@/lib/pricing";
import { COUNTRIES, LANGS, NICHES } from "@/lib/niches";
import type { ActionState } from "@/lib/action-state";
import { FieldError, FormMsg, fieldA11y } from "@/components/app/FormMsg";
import { ConfirmButton } from "@/components/app/ConfirmButton";
import { deleteAccountAdmin, refreshMetrics, requestPayoutForDeleted, setAccountStatus, setCreatorMacro, setReviewStatus, updateAccountAdmin, updateCreatorProfile } from "../actions";
import { formatDateTimeEs } from "@/lib/dates";

/**
 * Revisión del perfil (#170, #183, #265): lista de requisitos para aprobar; «Pedir cambios» (nota obligatoria) y
 * «Rechazar» (definitivo, con confirmación) son acciones distintas; «Ocultar a artistas» no bloquea el acceso.
 */
export function CreatorReviewForm({ creatorId, status, note, checklist }: { creatorId: string; status: ReviewStatus; note: string; checklist: { label: string; ok: boolean; key?: string }[] }) {
  const [state, action, pending] = useActionState(setReviewStatus, {} as ActionState);
  const missing = checklist.filter((c) => !c.ok);
  return (
    <form onSubmit={keepOnSubmit(action)} className="space-y-3" noValidate>
      <input type="hidden" name="id" value={creatorId} />
      <ul className="space-y-1 text-xs" aria-label="Requisitos para aprobar">
        {checklist.map((c) => (
          <li key={c.label} className={c.ok ? "text-ok" : "text-danger"}>
            {c.ok ? "✓" : "✗"} {c.label}
            <span className="sr-only">{c.ok ? " (cumplido)" : " (falta)"}</span>
          </li>
        ))}
      </ul>
      <div>
        {note && <p className="mb-2 rounded-lg border border-border px-3 py-2 text-xs text-muted"><span className="font-medium">Nota anterior:</span> {note}</p>}
        <label className="label" htmlFor="review-note">Nota para el creador</label>
        {/* Empieza vacía: cada decisión lleva su propia nota (la anterior se ve arriba). */}
        <textarea id="review-note" name="note" className="input min-h-20" placeholder="Si pides cambios, explícale qué debe corregir; lo recibirá por email." {...fieldA11y(state, "note")} />
        <FieldError state={state} name="note" />
      </div>
      <div className="flex flex-wrap gap-2">
        <button name="status" value="approved" className="btn-primary" disabled={pending || status === "approved"}>Aprobar</button>
        <button name="status" value="changes" className="btn-secondary" disabled={pending}>Pedir cambios</button>
        <button name="status" value="pending" className="btn-ghost" disabled={pending}>Volver a pendiente</button>
      </div>
      <div className="flex flex-wrap gap-2">
        <ConfirmButton label="Rechazar" name="status" value="rejected" danger className="btn-ghost text-xs" pending={pending} confirmLabel="Sí, rechazar" effect="Rechazo definitivo: recibirá el correo «No hemos podido aprobar tu perfil» (con la nota como motivo, si la escribes)." />
        {status !== "suspended" && (
          <ConfirmButton label="Ocultar a artistas" name="status" value="suspended" danger className="btn-ghost text-xs" pending={pending} confirmLabel="Sí, ocultar" effect="Los artistas dejarán de verlo y no podrá apuntarse a campañas nuevas. Podrá seguir entrando y cobrando. Recibirá un correo con la nota como motivo." />
        )}
      </div>
      {state.confirm && (
        <div className="space-y-2 rounded-lg border border-warn/40 bg-warn/5 p-3 text-xs">
          <p className="text-warn">{state.confirm}</p>
          <input type="hidden" name="force" value="1" />
          {state.fieldErrors?.min_note !== undefined && (
            <div>
              <label className="label" htmlFor="review-min-note">Motivo de la excepción (interno)</label>
              <textarea id="review-min-note" name="min_note" className="input min-h-16" maxLength={500} placeholder="Por qué entra sin llegar al mínimo de TikTok" {...fieldA11y(state, "min_note")} />
              <FieldError state={state} name="min_note" />
            </div>
          )}
          <button name="status" value="approved" className="btn-primary text-xs" disabled={pending}>Sí, aprobar igualmente</button>
        </div>
      )}
      <FormMsg state={state} />
      {!state.confirm && missing.length > 0 && status !== "approved" && <p className="help">Faltan {missing.length} requisito(s): al aprobar se te pedirá confirmación.</p>}
    </form>
  );
}

interface ProfileInput {
  display_name: string;
  email: string;
  country: string;
  content_language: string;
  audience_country: string;
  birth_date: string;
  niches: string[];
  suggested_override_eur: number | null;
  suggested_computed_cents: number | null;
  suggested_pricing_label: string;
  price_eur: number | null;
  internal_rating: number | null;
  internal_note: string;
}

/**
 * `readOnly`: admin sin «Gestionar campañas, creadores y vinculaciones» (ve los datos, no los guarda).
 * `canEditEmail`: cambiar el email exige además «Cambiar el email de una cuenta» (da acceso a la cuenta).
 */
export function CreatorProfileForm({ creatorId, v, readOnly = false, canEditEmail = true }: { creatorId: string; v: ProfileInput; readOnly?: boolean; canEditEmail?: boolean }) {
  const [state, action, pending] = useActionState(updateCreatorProfile, {} as ActionState);
  const [override, setOverride] = useState(v.suggested_override_eur != null ? String(v.suggested_override_eur) : "");
  const f = (name: string) => ({ id: `cp-${name}`, name, ...fieldA11y(state, name) });
  return (
    <form onSubmit={keepOnSubmit(action)} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="id" value={creatorId} />
      <fieldset disabled={readOnly} className="contents">
      <div>
        <label className="label" htmlFor="cp-display_name">Nombre</label>
        <input {...f("display_name")} className="input" defaultValue={v.display_name} required />
        <FieldError state={state} name="display_name" />
      </div>
      <div>
        <label className="label" htmlFor="cp-email">Email</label>
        {/* Sin el permiso el campo va en solo lectura (no deshabilitado): así se envía el email actual y no cuenta como cambio. */}
        <input {...f("email")} type="email" className="input" defaultValue={v.email} required readOnly={!canEditEmail} />
        {!canEditEmail && !readOnly && <p className="help">Solo puedes consultar el email: cambiarlo exige el permiso «Cambiar el email de una cuenta».</p>}
        <FieldError state={state} name="email" />
      </div>
      <div>
        <label className="label" htmlFor="cp-country">País del creador</label>
        <select {...f("country")} className="input" defaultValue={v.country}>
          {COUNTRIES.map(([c, l]) => (<option key={c} value={c}>{l}</option>))}
        </select>
        <FieldError state={state} name="country" />
      </div>
      <div>
        <label className="label" htmlFor="cp-content_language">Idioma del contenido</label>
        <select {...f("content_language")} className="input" defaultValue={v.content_language}>
          {LANGS.map(([c, l]) => (<option key={c} value={c}>{l}</option>))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="cp-audience_country">Audiencia principal</label>
        <select {...f("audience_country")} className="input" defaultValue={v.audience_country}>
          {AUDIENCE_COUNTRIES.map(([c, l]) => (<option key={c} value={c}>{l}</option>))}
        </select>
        <p className="help">Informativa para los artistas: no cambia el precio.</p>
      </div>
      <div>
        <label className="label" htmlFor="cp-birth_date">Fecha de nacimiento</label>
        <input {...f("birth_date")} type="date" className="input" defaultValue={v.birth_date} min="1900-01-01" />
        <p className="help">Sin ella, o con menos de 18 años, no se le puede aprobar ni apuntar a campañas.</p>
        <FieldError state={state} name="birth_date" />
      </div>
      <div>
        <label className="label" htmlFor="cp-niches">Tipo de sonidos (separado por comas)</label>
        <input {...f("niches")} className="input" defaultValue={v.niches.join(", ")} placeholder={NICHES.map(([k]) => k).join(", ")} />
        <p className="help">Valores posibles: {NICHES.map(([k]) => k).join(", ")}.</p>
      </div>
      <div>
        <label className="label" htmlFor="cp-suggested_override_eur">Precio sugerido manual (€)</label>
        <div className="flex gap-2">
          <input {...f("suggested_override_eur")} type="number" step="0.01" min={0} className="input min-w-0" value={override} onChange={(e) => setOverride(e.target.value)} placeholder="Vacío = el calculado" />
          {override !== "" && <button type="button" className="btn-ghost shrink-0 px-2 text-xs" onClick={() => setOverride("")}>Volver al calculado</button>}
        </div>
        <p className="help">Calculado: {formatEur(v.suggested_computed_cents)} ({v.suggested_pricing_label}). Si pones un valor, se usa ese y no cambia al revisar estadísticas o cuentas.</p>
        <FieldError state={state} name="suggested_override_eur" />
      </div>
      <div>
        <label className="label" htmlFor="cp-price_eur">Precio fijado (€)</label>
        <input {...f("price_eur")} type="number" step="1" className="input" defaultValue={v.price_eur ?? ""} min={1} max={10000} placeholder="Vacío = sin precio" />
        <FieldError state={state} name="price_eur" />
      </div>
      <div>
        <label className="label" htmlFor="cp-internal_rating">Valoración interna (1–5)</label>
        <select {...f("internal_rating")} className="input" defaultValue={v.internal_rating ?? ""}>
          <option value="">—</option>
          {[1, 2, 3, 4, 5].map((n) => (<option key={n} value={n}>{n}</option>))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="cp-internal_note">Nota interna (no la ve el creador)</label>
        <input {...f("internal_note")} className="input" defaultValue={v.internal_note} />
      </div>
      </fieldset>
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <button className="btn-primary" disabled={pending}>{pending ? "Guardando…" : "Guardar ficha"}</button>
          <FormMsg state={state} okText="Guardado." />
        </div>
      )}
    </form>
  );
}

/** `readOnly`: admin sin «Gestionar campañas, creadores y vinculaciones» (ve las cifras, no las cambia). */
export function CreatorAccountRow({ creatorId, account, scrapingEnabled, readOnly = false }: { creatorId: string; account: CreatorAccount; scrapingEnabled: boolean; readOnly?: boolean }) {
  const [uState, uAction, uPending] = useActionState(updateAccountAdmin, {} as ActionState);
  const [rState, rAction, rPending] = useActionState(refreshMetrics, {} as ActionState);
  const [dState, dAction, dPending] = useActionState(deleteAccountAdmin, {} as ActionState);
  const id = (n: string) => `acc-${account.id}-${n}`;
  return (
    <div className="space-y-2 py-3">
      {/* key: tras «Releer» los campos se vuelven a pintar con las cifras nuevas (con defaultValue se quedaban las de antes). */}
      <form key={account.measured_at ?? ""} onSubmit={keepOnSubmit(uAction)} className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[110px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
        <input type="hidden" name="id" value={creatorId} />
        <input type="hidden" name="account_id" value={account.id} />
        <fieldset disabled={readOnly} className="contents">
        <div>
          <span className="label">Red</span>
          <p className="py-2 text-sm font-medium capitalize">{account.platform}</p>
        </div>
        <div>
          <label className="label" htmlFor={id("handle")}>Usuario</label>
          <input id={id("handle")} name="handle" className="input" defaultValue={account.handle} {...fieldA11y(uState, "handle")} />
        </div>
        <div>
          <label className="label" htmlFor={id("followers")}>Seguidores</label>
          <input id={id("followers")} name="followers" type="number" className="input" defaultValue={account.followers ?? ""} min={0} placeholder="Sin dato" {...fieldA11y(uState, "followers")} />
        </div>
        <div>
          <label className="label" htmlFor={id("median")}>Mediana de views (30 días)</label>
          <input id={id("median")} name="median_views" type="number" className="input" defaultValue={account.median_views_30d ?? ""} min={0} placeholder="Sin dato" {...fieldA11y(uState, "median_views")} />
        </div>
        <div className="flex flex-col gap-1">
          <label className="flex items-center gap-1.5 text-xs" htmlFor={id("verified")}>
            <input id={id("verified")} type="checkbox" name="verified" value="1" defaultChecked={account.verified} /> Verificado
          </label>
          {!readOnly && <button className="btn-secondary text-xs" disabled={uPending}>{uPending ? "Guardando…" : "Guardar"}</button>}
        </div>
        </fieldset>
      </form>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        {account.url && <a className="text-brand hover:underline" href={account.url} target="_blank" rel="noreferrer">Abrir perfil</a>}
        {account.measured_at && <span>· medido {formatDateTimeEs(account.measured_at)}</span>}
        {account.videos_30d != null && <span>· {account.videos_30d} vídeos en 30 días</span>}
        {scrapingEnabled && !readOnly && (
          <form action={rAction} className="inline">
            <input type="hidden" name="id" value={creatorId} />
            <input type="hidden" name="account_id" value={account.id} />
            <button className="btn-ghost px-2 text-xs" disabled={rPending}>{rPending ? "Leyendo…" : `· Releer con ${account.platform === "tiktok" ? "Chartex" : "Apify"}`}</button>
          </form>
        )}
        {!readOnly && (
          <form action={dAction} className="inline-flex">
            <input type="hidden" name="id" value={creatorId} />
            <input type="hidden" name="account_id" value={account.id} />
            <ConfirmButton label="· Quitar cuenta" danger className="btn-ghost px-2 text-xs" pending={dPending} confirmLabel="Sí, quitar" effect={`Se borra la cuenta ${account.platform} @${account.handle} y todo su historial de mediciones; el sugerido se recalcula con las demás.`} />
          </form>
        )}
      </div>
      <FormMsg state={uState.error || uState.ok ? uState : rState.error || rState.ok ? rState : dState} />
    </div>
  );
}

/** Bloquear el ACCESO a la cuenta (no confundir con ocultar el perfil a los artistas) (#265). */
export function CreatorAccountStatusForm({ creatorId, status }: { creatorId: string; status: AccStatus }) {
  const [state, action, pending] = useActionState(setAccountStatus, {} as ActionState);
  return (
    <form onSubmit={keepOnSubmit(action)} className="mt-3 space-y-2">
      <input type="hidden" name="id" value={creatorId} />
      {status === "active" ? (
        <>
          <p className="help">Bloquear impide entrar en la plataforma (también cierra su sesión). Para que solo deje de verlo la gente de los artistas, usa «Ocultar a artistas» en Revisión.</p>
          <label className="label" htmlFor="block-reason">Motivo (lo recibe por correo)</label>
          <input id="block-reason" name="reason" className="input" {...fieldA11y(state, "reason")} />
          <FieldError state={state} name="reason" />
          <ConfirmButton label="Bloquear acceso" name="status" value="suspended" danger pending={pending} confirmLabel="Sí, bloquear" effect="No podrá entrar ni hacer nada en su panel. Recibirá un correo con el motivo." />
        </>
      ) : (
        <ConfirmButton label="Desbloquear acceso" name="status" value="active" pending={pending} confirmLabel="Sí, desbloquear" effect="Podrá volver a entrar. Recibirá un correo avisándole." />
      )}
      <FormMsg state={state} />
    </form>
  );
}

/**
 * Cobro de un creador dado de baja o con la cuenta bloqueada con saldo disponible: ya no puede entrar a pedirlo, así
 * que se crea desde aquí.
 * Sin datos de cobro no se puede: hay que pedírselos (el botón lo explica).
 */
export function DeletedCreatorPayoutForm({ creatorId, availableLabel, hasFiscal, deleted = true, paypal = false, accountState = deleted ? "deleted" : "suspended" }: { creatorId: string; availableLabel: string; hasFiscal: boolean; deleted?: boolean; paypal?: boolean; accountState?: "deleted" | "suspended" | "active" }) {
  const [state, action, pending] = useActionState(requestPayoutForDeleted, {} as ActionState);
  return (
    <form action={action} className="mt-4 space-y-2 rounded-lg border border-warn/40 bg-warn/5 p-3 text-xs">
      <input type="hidden" name="id" value={creatorId} />
      <p>{accountState === "active" ? <>Tiene <strong>{availableLabel}</strong> disponibles. Puedes pedir el cobro en su nombre: lo verá en su panel como pedido por Ritmya.</> : <>Cuenta {accountState === "deleted" ? "dada de baja" : "bloqueada"} con <strong>{availableLabel}</strong> disponibles: ya no puede pedir el cobro desde su panel.</>}</p>
      {hasFiscal ? (
        <>
          {accountState === "active" && (
            <label className="flex items-center gap-2">
              <input type="checkbox" name="early" value="1" /> Cobro anticipado (incluye lo que aún no ha cumplido el plazo, con su % de gestión, como si lo pidiera él)
            </label>
          )}
          <ConfirmButton label="Crear el cobro en su nombre" pending={pending} confirmLabel="Sí, crear el cobro" effect={accountState === "active" ? `Se crea el cobro con las mismas reglas que si lo pidiera desde su panel (plazo de cobro; si es anticipado, su % de gestión y su mínimo; y la comisión de transferencia si su IBAN no es de Revolut) a su ${paypal ? "cuenta de PayPal" : "IBAN"}. Después se paga desde Dinero → Cobros.` : `Se crea un cobro de ${availableLabel} (sin comisión) a su ${paypal ? "cuenta de PayPal" : "IBAN"}. Después se paga desde Dinero → Cobros, como cualquier otro.`} />
        </>
      ) : (
        <p className="text-warn">No tiene datos de cobro (NIF e IBAN): rellénalos en «Datos de cobro» o pídeselos antes de crear el cobro.</p>
      )}
      <FormMsg state={state} />
    </form>
  );
}


/**
 * Macroinfluencer (16/11/2026): precio fijo por vídeo (lo que cobra el creador en sus colaboraciones macro, aparte de
 * las campañas normales) y comisión especial opcional. Los artistas lo ven en su apartado «Macroinfluencers».
 */
export function CreatorMacroForm({ creatorId, v, generalFeePct, readOnly = false }: { creatorId: string; v: { macro: boolean; price_eur: number | null; fee_pct: number | null; content_creator?: boolean; fixed_eur?: number | null; signup_code?: "macro" | "music" | null; requested_eur?: number | null; admin_invited?: boolean }; generalFeePct: number; readOnly?: boolean }) {
  const [state, action, pending] = useActionState(setCreatorMacro, {} as ActionState);
  // Alta con RitmyaMacro: se propone marcarlo con el precio que pidió (Ritmya lo valida al guardar).
  const [on, setOn] = useState(v.macro || (v.signup_code === "macro" && v.price_eur == null));
  const f = (name: string) => ({ id: `cm-${name}`, name, ...fieldA11y(state, name) });
  return (
    <form onSubmit={keepOnSubmit(action)} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="id" value={creatorId} />
      {v.signup_code && (
        <p className="rounded-lg border border-brand/40 bg-brand/10 p-3 text-sm sm:col-span-2">
          Se registró con el código de <strong>{v.signup_code === "macro" ? "macroinfluencer (RitmyaMacro)" : "creador de contenido de música (RitmyaMusica)"}</strong>
          {v.requested_eur != null ? <> y dice que cobra <strong>{v.requested_eur.toLocaleString("es-ES")} € por vídeo</strong></> : null}. Revísalo y guarda la marca con el precio que acordéis.
        </p>
      )}
      {v.admin_invited && <p className="text-xs text-muted sm:col-span-2">Lo dio de alta Ritmya: hace el alta él y queda aprobado al terminarla, sin revisión.</p>}
      <fieldset disabled={readOnly} className="contents">
        <div className="sm:col-span-2">
          <label className="label" htmlFor="cm-fixed_price_eur">Precio fijo en las campañas (€ por vídeo, lo que cobra)</label>
          <input {...f("fixed_price_eur")} type="number" step="1" min={1} max={100000} className="input" defaultValue={v.fixed_eur ?? ""} placeholder="Vacío = según sus views" />
          <p className="help">El mismo en todos los formatos y en todas las campañas, sin depender de sus views: el artista no puede negociarlo. Cambiarlo pide «Ajustar dinero»; vale para las propuestas nuevas.</p>
          <FieldError state={state} name="fixed_price_eur" />
        </div>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" name="macro" className="mt-0.5" checked={on} onChange={(e) => setOn(e.target.checked)} />
          <span>
            <span className="font-medium">Es macroinfluencer</span>
            <span className="block text-xs text-muted">Los artistas lo ven en «Macroinfluencers» y le proponen colaboraciones aparte de las campañas normales (sin premios ni negociación) a este precio fijo por vídeo; él las acepta o las rechaza. El artista lo ve con su servicio dentro (÷ 0,80 con el 20 % por defecto: 100 € → 125 €). En las campañas normales sigue con su precio normal.</span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" name="content_creator" className="mt-0.5" defaultChecked={v.content_creator || v.signup_code === "music"} />
          <span>
            <span className="font-medium">Es creador de contenido</span>
            <span className="block text-xs text-muted">Habla de música (no hace trends). Queda marcado para las campañas de «Creadores de contenido», que los artistas ven como «Pronto» hasta que se activen.</span>
          </span>
        </label>
        {on && (
          <>
            <div>
              <label className="label" htmlFor="cm-macro_price_eur">Precio fijo por vídeo (€, lo que cobra el creador)</label>
              <input {...f("macro_price_eur")} type="number" step="1" min={1} className="input" defaultValue={v.price_eur ?? (v.signup_code === "macro" ? (v.requested_eur ?? "") : "")} required />
              <FieldError state={state} name="macro_price_eur" />
            </div>
            <div>
              <label className="label" htmlFor="cm-macro_fee_pct">Comisión especial (%)</label>
              <input {...f("macro_fee_pct")} type="number" step="0.5" min={0} max={50} className="input" defaultValue={v.fee_pct ?? ""} placeholder={`Vacío = la general (${generalFeePct} %)`} />
              <p className="help">Lo que se le descuenta de cada vídeo de sus colaboraciones macro. Vale para las propuestas nuevas.</p>
              <FieldError state={state} name="macro_fee_pct" />
            </div>
          </>
        )}
      </fieldset>
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <button className="btn-primary" disabled={pending}>{pending ? "Guardando…" : "Guardar"}</button>
          <FormMsg state={state} okText="Guardado." />
        </div>
      )}
    </form>
  );
}
