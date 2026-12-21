"use client";
import { toOrgGross, toOrgPrice } from "@/lib/economics";
import { keepOnSubmit } from "@/lib/keep-form";
import Link from "next/link";
import { useActionState, useId, useRef, useState, useTransition } from "react";
import type { Campaign, CampaignStatus } from "@/lib/database.types";
import { adjustApplicationAdmin, createCampaign, decideApplicationAdmin, deleteCampaign, duplicateCampaign, removeCreatorAdmin, reviewVideoAdmin, setCampaignStatus, strikeAdmin, updateCampaign } from "./actions";
import { Icon } from "@/components/app/icons";
import { clampEur, PriceSlider } from "@/components/app/creator/PriceSlider";
import { CampaignFields } from "@/components/app/campaign/CampaignFields";
import type { Format } from "@/lib/campaign-formats";
import { formatMoney } from "@/lib/pricing";
import type { ActionState } from "@/lib/action-state";
import { FormMsg } from "@/components/app/FormMsg";
import { ConfirmButton } from "@/components/app/ConfirmButton";
import { ForceDeleteNotice } from "@/components/app/ForceDeleteNotice";
import { ADMIN_TRANSITIONS, transitionEffect, transitionLabel } from "@/lib/campaign-transitions";
import { releaseVideoCommitmentAdmin } from "./publication-actions";

type CampaignState = ActionState;

function Msg({ state }: { state: CampaignState }) {
  return <FormMsg state={state} okText="Guardado." />;
}

type OrgOption = { id: string; name: string; balance_cents?: number; service_pct?: number };

function Fields({ v, orgs, lockOrg, lockReason, money, state, budgetLocked, formatDefaults }: { v?: Partial<Campaign>; orgs: OrgOption[]; lockOrg?: string; lockReason?: string; money?: { used_cents: number }; state?: CampaignState; budgetLocked?: boolean; formatDefaults?: Record<Format, number> }) {
  const [orgId, setOrgId] = useState(lockOrg ?? v?.org_id ?? "");
  const balance = orgs.find((o) => o.id === orgId)?.balance_cents;
  // Presupuesto total (10/11/2026): el admin lo escribe como lo ve el artista, con el servicio de su organización dentro
  // (1.000 € al 20 % = 800 € de bolsa). Se guarda en neto (la acción lo convierte con el % de la organización).
  const pct = orgs.find((o) => o.id === orgId)?.service_pct ?? 20;
  const gross = (cents: number | null | undefined) => toOrgGross(cents ?? null, pct);
  return (
    <>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="org_id">Organización (artista, sello, distribuidora)</label>
        {lockOrg ? (
          <>
            <input type="hidden" name="org_id" value={lockOrg} />
            <p className="py-2 text-sm font-medium">{orgs.find((o) => o.id === lockOrg)?.name ?? lockOrg}</p>
            {lockReason && <p className="help">{lockReason}</p>}
          </>
        ) : (
          <select className="input" id="org_id" name="org_id" value={orgId} onChange={(e) => setOrgId(e.target.value)} required>
            <option value="">Elige…</option>
            {orgs.map((o) => (<option key={o.id} value={o.id}>{o.name}</option>))}
          </select>
        )}
        {balance != null && <p className="help">Saldo de la organización: {formatMoney(balance)}.</p>}
      </div>
      {/* Contenido común con el formulario de la organización (src/components/app/campaign/CampaignFields.tsx). */}
      {/* Sin «Mover dinero» la bolsa se ve pero no se cambia: se envía la actual para que no cuente como cambio (al crear, ninguna). */}
      {budgetLocked && <input type="hidden" name="budget_eur" value={v?.budget_cents != null ? String((gross(v.budget_cents) ?? 0) / 100) : ""} />}
      <CampaignFields key={pct} v={v ? { ...v, budget_cents: gross(v.budget_cents), suggested_min_cents: toOrgPrice(v.suggested_min_cents ?? null, pct), suggested_max_cents: toOrgPrice(v.suggested_max_cents ?? null, pct) } : v} budget={{ editable: !budgetLocked, grossPct: pct, spentCents: money?.used_cents != null ? (gross(money.used_cents) ?? undefined) : undefined, spentLabel: "Ya gastado o comprometido (vídeos aprobados, en revisión o sin pagar y bonus reservados; el presupuesto reserva además su parte de premios)", balanceCents: balance != null ? (gross(balance) ?? undefined) : undefined, note: budgetLocked ? (v ? "Cambiar el presupuesto exige el permiso «Mover dinero»." : "Fijar el presupuesto exige el permiso «Mover dinero»: la campaña se crea sin presupuesto y quien lo tenga puede ponérselo después.") : undefined }} cpm={{ editable: false, note: `El CPM es fijo: depende solo del formato (Admin → Parámetros), no del artista ni de la campaña. Lo que cobra cada creador sale de la tabla de tramos de views. Aquí solo cuenta el % de Ritmya de la organización (${pct} %), que se cambia en su ficha.`, formatDefaults }} errors={state?.fieldErrors} services={{ editable: true, note: v?.service_fee_cents ? `La organización contrató servicios por ${formatMoney(v.service_fee_cents)} (se cobran al publicarla). Cambiar las casillas aquí no cambia esa cuota.` : "Desde aquí solo fijan quién decide propuestas y vídeos; no cobran nada a la organización." }} />
      {!v && (
        <div>
          <label className="label" htmlFor="status">Al crearla</label>
          <select className="input" id="status" name="status" defaultValue="pending_approval">
            <option value="pending_approval">Enviar a la organización para que la apruebe</option>
            <option value="draft">Guardar como borrador</option>
          </select>
          <p className="help">«Enviar» avisa por email a su equipo.</p>
        </div>
      )}
    </>
  );
}

/** `budgetLocked`: sin «Mover dinero» (lo exige createCampaign para fijar la bolsa), se crea sin bolsa. */
export function NewCampaignForm({ orgs, orgId, budgetLocked, formatDefaults }: { orgs: OrgOption[]; orgId?: string; budgetLocked?: boolean; formatDefaults?: Record<Format, number> }) {
  const [state, action, pending] = useActionState(createCampaign, {} as CampaignState);
  return (
    <form onSubmit={keepOnSubmit(action)} className="card grid max-w-3xl gap-4 sm:grid-cols-2">
      <Fields orgs={orgs} lockOrg={orgId} state={state} budgetLocked={budgetLocked} formatDefaults={formatDefaults} />
      <div className="flex items-center gap-3 sm:col-span-2">
        <button className="btn-primary" disabled={pending}>{pending ? "Creando…" : "Crear campaña"}</button>
        <Link href="/app/admin/campanas" className="btn-ghost">Cancelar</Link>
        <Msg state={state} />
      </div>
    </form>
  );
}

/** `orgLocked`: la campaña ya tiene propuestas aceptadas o cargos, así que no puede cambiar de organización (#163). */
/** `readOnly`: admin sin «Gestionar campañas, creadores y vinculaciones» (ve los datos, no los guarda). */
/** `usedCents`: gastado + comprometido (el mínimo de la bolsa en admin_set_campaign_budget). */
export function EditCampaignForm({ campaign, orgs, orgLocked, usedCents, budgetLocked, readOnly = false, formatDefaults }: { campaign: Campaign; orgs: OrgOption[]; orgLocked: boolean; usedCents: number; budgetLocked?: boolean; readOnly?: boolean; formatDefaults?: Record<Format, number> }) {
  const [state, action, pending] = useActionState(updateCampaign, {} as CampaignState);
  return (
    <form onSubmit={keepOnSubmit(action)} className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="id" value={campaign.id} />
      <fieldset disabled={readOnly} className="contents">
        <Fields v={campaign} orgs={orgs} lockOrg={orgLocked ? campaign.org_id : undefined} lockReason={orgLocked ? "Tiene creadores aceptados o cargos: no puede cambiar de organización." : undefined} money={{ used_cents: usedCents }} state={state} budgetLocked={budgetLocked} formatDefaults={formatDefaults} />
      </fieldset>
      {!readOnly && (
        <div className="flex items-center gap-3 sm:col-span-2">
          <button className="btn-primary" disabled={pending}>{pending ? "Guardando…" : "Guardar cambios"}</button>
          <Msg state={state} />
        </div>
      )}
    </form>
  );
}

/** Solo las transiciones permitidas (la misma tabla que comprueba el servidor), con confirmación cuando hay efectos (#165, #186). */
/** `orgPaused`: la organización está en pausa; publicar o reanudar lo avisa en la confirmación. */
export function StatusButtons({ id, status, orgPaused = false }: { id: string; status: Campaign["status"]; orgPaused?: boolean }) {
  const [state, action, pending] = useActionState(setCampaignStatus, {} as CampaignState);
  const [dupPending, startDup] = useTransition();
  const [dupErr, setDupErr] = useState<string | null>(null);
  const next = ADMIN_TRANSITIONS[status as CampaignStatus] ?? [];
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      {next.includes("cancelled") && status !== "draft" && (
        <>
          <label className="sr-only" htmlFor={`cancel-reason-${id}`}>Motivo si la cancelas</label>
          <input id={`cancel-reason-${id}`} name="reason" className="input max-w-64 text-xs" placeholder="Motivo si la cancelas (lo reciben los creadores)" maxLength={500} />
        </>
      )}
      {next.map((to) => {
        const pausedWarning = orgPaused && (to === "approved" || to === "active" || to === "pending_approval") ? "Ojo: la organización está en pausa; mientras lo esté, la campaña no admite creadores ni corren sus plazos." : null;
        const effect = [transitionEffect(to), pausedWarning].filter(Boolean).join(" ") || null;
        const label = transitionLabel(status as CampaignStatus, to);
        return effect ? (
          <ConfirmButton key={to} label={label} name="status" value={to} danger={to === "cancelled"} className="btn-secondary text-xs" pending={pending} confirmLabel={`Sí, ${label.toLowerCase()}`} effect={effect} />
        ) : (
          <button key={to} name="status" value={to} className="btn-secondary text-xs" disabled={pending}>{label}</button>
        );
      })}
      {!next.length && (
        <>
          <p className="text-xs text-muted">{status === "cancelled" ? "Campaña cancelada" : "Campaña terminada"}: para repetirla, duplícala (la copia empieza como borrador).</p>
          <button type="button" className="btn-secondary text-xs" disabled={dupPending} onClick={() => startDup(async () => { const r = await duplicateCampaign(id); if (r?.error) setDupErr(r.error); })}>{dupPending ? "Duplicando…" : "Duplicar"}</button>
          {dupErr && <span role="alert" className="text-xs text-danger">{dupErr}</span>}
        </>
      )}
      <FormMsg state={state} className="w-full" />
    </form>
  );
}

/** `expectedCents`: el precio (neto) que ve el admin; si cambia mientras tanto, aceptar falla en lugar de aceptar otro. */
/**
 * `minCents`/`maxCents` (en bruto, como lo ve el artista): rango del creador guardado al proponer. Con él, la
 * contraoferta se elige con una barra entre el mínimo y el máximo, como en el panel del artista (Joan, 18/12/2026).
 * `floorCents`: lo menos que se puede escribir. Es su mínimo si en Parámetros está «No dejar bajar del mínimo del rango
 * del creador»; si no, 1 € para el creador (B7). La barra va de céntimo en céntimo para llegar a los extremos con céntimos.
 */
export function ApplicationDecision({ id, campaignId, status, expectedCents = null, priceLabel = "", minCents = null, floorCents = null, maxCents = null, startCents = null }: { id: string; campaignId: string; status: string; expectedCents?: number | null; priceLabel?: string; minCents?: number | null; floorCents?: number | null; maxCents?: number | null; startCents?: number | null }) {
  const [state, action, pending] = useActionState(decideApplicationAdmin, {} as CampaignState);
  const [counter, setCounter] = useState(false);
  const bar = minCents != null && maxCents != null && maxCents > minCents ? { min: minCents / 100, max: maxCents / 100, floor: Math.min(floorCents ?? minCents, minCents) / 100 } : null;
  const [counterEur, setCounterEur] = useState<number>(() => (bar ? clampEur((startCents ?? maxCents ?? 0) / 100, bar.min, bar.max) : Number.NaN));
  const uid = useId();
  if (status !== "requested" && status !== "countered") return state.error || state.ok ? <FormMsg state={state} /> : null;
  return (
    <form action={action} className="flex flex-wrap items-center gap-1">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="campaign_id" value={campaignId} />
      {expectedCents != null && <input type="hidden" name="expected_cents" value={expectedCents} />}
      {!counter ? (
        <>
          {status === "countered" ? (
            <ConfirmButton label="Aceptar la contraoferta" name="action" value="accept" popover className="btn-primary px-3 text-xs" pending={pending} confirmLabel="Sí, aceptar en su nombre" effect={<>Aceptas en nombre del creador la contraoferta de <strong>{priceLabel}</strong> por vídeo: entra en la campaña y se le avisa por correo.</>} />
          ) : (
            <button name="action" value="accept" className="btn-primary px-3 text-xs" disabled={pending}>Aceptar</button>
          )}
          <button type="button" className="btn-secondary px-3 text-xs" onClick={() => setCounter(true)}>Contraoferta</button>
          <ConfirmButton label="Rechazar" name="action" value="reject" danger popover className="btn-ghost px-2 text-xs" pending={pending} confirmLabel="Sí, rechazar" effect="El creador recibe un correo de que esta vez no ha entrado." />
        </>
      ) : (
        <>
          {bar ? (
            <div className="w-full max-w-sm">
              <label className="text-xs text-muted" htmlFor={`${uid}-counter`}>Contraoferta por vídeo (para el artista), entre su mínimo y su máximo{bar.floor < bar.min ? " (escribiendo, puede ser menos)" : ""}</label>
              <PriceSlider id={`${uid}-counter`} label="Contraoferta en euros por vídeo" value={counterEur} onChange={setCounterEur} min={bar.min} max={bar.max} step={0.01} inputMin={bar.floor} />
              <input type="hidden" name="counter_eur" value={Number.isFinite(counterEur) ? String(clampEur(counterEur, bar.floor, bar.max)) : ""} />
            </div>
          ) : (
            <>
              <label className="sr-only" htmlFor={`${uid}-counter`}>Contraoferta en euros</label>
              <input id={`${uid}-counter`} name="counter_eur" type="number" min="1" max="100000" step="0.01" className="input max-w-24 text-xs" placeholder="€" required />
            </>
          )}
          <label className="sr-only" htmlFor={`${uid}-note`}>Nota para el creador</label>
          <input id={`${uid}-note`} name="note" className="input max-w-40 text-xs" placeholder="Nota (opcional)" maxLength={500} />
          <button name="action" value="counter" className="btn-primary px-3 text-xs" disabled={pending}>Enviar</button>
          <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setCounter(false)}>Cancelar</button>
        </>
      )}
      <FormMsg state={state} className="w-full" />
    </form>
  );
}

/**
 * Revisión de un vídeo por el admin. Con pay_on = 'publication' aprobar el borrador no paga: el cargo y el abono
 * llegan al verificar la publicación (como en el panel de la organización, #304).
 */
/** `changesBlocked`: por qué no se pueden pedir cambios (la campaña ya no admite subidas); entonces solo aprobar o rechazar. */
/** `canApprove`: aprobar compromete o paga dinero y exige «Mover dinero» (reviewVideoAdmin). */
export function VideoReview({ id, campaignId, status, priceLabel, creatorName, payOn = "approval", changesBlocked, canApprove = true }: { id: string; campaignId: string; status: string; priceLabel?: string; creatorName?: string; payOn?: "approval" | "publication"; changesBlocked?: string; canApprove?: boolean }) {
  const [state, action, pending] = useActionState(reviewVideoAdmin, {} as CampaignState);
  const uid = useId();
  if (status !== "submitted" && status !== "changes_requested") return state.ok ? <FormMsg state={state} /> : null;
  return (
    <form action={action} className="flex flex-wrap items-center gap-1">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="campaign_id" value={campaignId} />
      <label className="sr-only" htmlFor={`${uid}-comment`}>Comentario para el creador</label>
      <input id={`${uid}-comment`} name="comment" className="input max-w-52 text-xs" placeholder="Comentario para el creador" maxLength={1000} />
      {!canApprove ? (
        <button type="button" className="btn-primary px-3 text-xs" disabled title="Aprobar exige el permiso «Mover dinero»">{payOn === "publication" ? "Aprobar vídeo" : "Aprobar y pagar"}</button>
      ) : priceLabel ? (
        payOn === "publication" ? (
          <ConfirmButton label="Aprobar vídeo" name="status" value="approved" className="btn-primary px-3 text-xs" pending={pending} confirmLabel="Sí, aprobar vídeo" effect={<><strong>{priceLabel}</strong> quedan comprometidos en el presupuesto; se cargan a la organización cuando se verifique la publicación y a {creatorName ?? "el creador"} le llega ese precio menos su comisión.</>} />
        ) : (
          <ConfirmButton label={`Aprobar y pagar ${priceLabel}`} name="status" value="approved" className="btn-primary px-3 text-xs" pending={pending} confirmLabel="Sí, aprobar y pagar" effect={<>Se cargan <strong>{priceLabel}</strong> al presupuesto y al saldo de la organización; a {creatorName ?? "el creador"} le llega ese precio menos su comisión.</>} />
        )
      ) : (
        <button type="button" className="btn-primary px-3 text-xs" disabled title="Sin propuesta aceptada: no se puede aprobar">{payOn === "publication" ? "Aprobar vídeo" : "Aprobar y pagar"}</button>
      )}
      {changesBlocked ? <span className="text-xs text-muted">{changesBlocked}</span> : <button name="status" value="changes_requested" className="btn-secondary px-3 text-xs" disabled={pending}>Pedir cambios</button>}
      {!canApprove && <span className="w-full text-xs text-muted">Aprobar exige el permiso «Mover dinero»: puedes pedir cambios o rechazar.</span>}
      <ConfirmButton label="Rechazar" name="status" value="rejected" danger className="btn-ghost px-2 text-xs" pending={pending} confirmLabel="Sí, rechazar" effect="El vídeo queda rechazado y el creador recibe el comentario por correo." />
      <FormMsg state={state} className="w-full" />
    </form>
  );
}

/**
 * «Liberar compromiso» (#F2): vídeo aprobado sin pagar ni verificar que no se va a publicar. Pasa a rechazado con el
 * motivo y deja libre lo comprometido en la bolsa (y la reserva de bonus). Sin movimiento de dinero.
 */
export function ReleaseCommitmentAdmin({ videoId, campaignId, priceLabel }: { videoId: string; campaignId: string; priceLabel?: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const uid = useId();
  if (msg?.ok) return <p role="status" className="text-xs text-ok">{msg.text}</p>;
  if (!open) return <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setOpen(true)}>Liberar compromiso</button>;
  return (
    <div className="flex flex-wrap items-center gap-1">
      <label className="sr-only" htmlFor={`${uid}-reason`}>Motivo (lo verán el creador y la organización)</label>
      <input id={`${uid}-reason`} className="input max-w-64 text-xs" placeholder="Motivo (lo verán el creador y la organización)" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
      <ConfirmButton
        label="Liberar"
        danger
        className="btn-secondary px-3 text-xs"
        pending={pending}
        confirmLabel="Sí, liberar"
        effect={<>El vídeo pasa a rechazado y {priceLabel ? <strong>{priceLabel}</strong> : "su precio"} deja de estar comprometido en el presupuesto (también su reserva de bonus). No se paga ni se carga nada. Avisamos al creador para que no lo publique.</>}
        onConfirm={() => start(async () => { const r = await releaseVideoCommitmentAdmin({ video_id: videoId, campaign_id: campaignId, reason }); setMsg(r.ok ? { ok: true, text: r.info ?? "Hecho." } : { ok: false, text: r.error ?? "Error" }); })}
      />
      <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setOpen(false)}>Cancelar</button>
      {msg && !msg.ok && <span role="alert" className="w-full text-xs text-danger">{msg.text}</span>}
    </div>
  );
}

/** Borrar una campaña: si tiene algo dentro, el servidor dice qué y pide una segunda confirmación («Eliminar igualmente»). */
function useDeleteCampaign(id: string) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const run = (force = false) =>
    start(async () => {
      setErr(null);
      const r = await deleteCampaign(id, force);
      if (r?.confirm && r.force) return setConfirm(r.confirm);
      setConfirm(null);
      if (r?.error) setErr(r.error);
      else if (r?.info) setInfo(r.info);
    });
  return { pending, err, info, confirm, run, cancel: () => setConfirm(null) };
}

export function DeleteCampaignButton({ id, name }: { id: string; name: string }) {
  const d = useDeleteCampaign(id);
  return (
    <span className="flex flex-wrap items-center gap-2 text-xs">
      <ConfirmButton label="Borrar campaña" danger className="btn-ghost text-xs" pending={d.pending} confirmLabel="Sí, borrar" effect={<>¿Borrar «{name}»? Si tiene propuestas, vídeos o cargos, te diremos qué antes de seguir.</>} onConfirm={() => d.run()} />
      {d.confirm && <ForceDeleteNotice text={d.confirm} pending={d.pending} onForce={() => d.run(true)} onCancel={d.cancel} />}
      {d.err && <span role="alert" className="text-danger">{d.err}</span>}
      {d.info && <span role="status" className="text-muted">{d.info}</span>}
    </span>
  );
}

/** `canDelete`: borrar exige «Organizaciones y equipos» (deleteCampaign); sin él no se enseña la papelera. */
export function CampaignRowActions({ id, name, status, canDelete = false }: { id: string; name: string; status: Campaign["status"]; canDelete?: boolean }) {
  const [state, action, pending] = useActionState(setCampaignStatus, {} as CampaignState);
  const [dupPending, startDup] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const del = useDeleteCampaign(id);
  const pausing = status === "active";
  return (
    <div className="flex flex-wrap items-center justify-end gap-1">
      {(status === "active" || status === "paused") && (
        <form action={action} className="inline-flex">
          <input type="hidden" name="id" value={id} />
          <ConfirmButton
            label={<><Icon name={pausing ? "pause" : "play"} size={16} /><span className="sr-only">{pausing ? "Pausar" : "Reanudar"} «{name}»</span></>}
            name="status"
            value={pausing ? "paused" : "active"}
            popover
            className="rounded-lg p-1.5 text-muted hover:bg-foreground/5 hover:text-foreground"
            pending={pending}
            confirmLabel={pausing ? "Sí, pausar" : "Sí, reanudar"}
            effect={pausing ? transitionEffect("paused") : "La campaña se reanuda: en marcha si tiene creadores aceptados; si no, vuelve a «Aprobada». Se avisa a los creadores aceptados y a la organización."}
          />
        </form>
      )}
      <button type="button" aria-label={`Duplicar «${name}»`} title="Duplicar" className="rounded-lg p-1.5 text-muted hover:bg-foreground/5 hover:text-foreground" disabled={dupPending} onClick={() => startDup(async () => { const r = await duplicateCampaign(id); if (r?.error) setErr(r.error); })}>
        <Icon name="copy" size={16} />
      </button>
      {canDelete && <ConfirmButton label={<><Icon name="trash" size={16} /><span className="sr-only">Borrar «{name}»</span></>} danger popover className="rounded-lg p-1.5 text-muted hover:bg-danger/10 hover:text-danger" pending={del.pending} confirmLabel="Sí, borrar" effect={<>¿Borrar «{name}»? Si tiene propuestas, vídeos o cargos, te diremos qué antes de seguir.</>} onConfirm={() => del.run()} />}
      {del.confirm && <ForceDeleteNotice className="basis-full" text={del.confirm} pending={del.pending} onForce={() => del.run(true)} onCancel={del.cancel} />}
      {(err || del.err || state.error) && <span role="alert" className="text-xs text-danger">{err ?? del.err ?? state.error}</span>}
      {del.info && <span role="status" className="basis-full text-right text-xs text-muted">{del.info}</span>}
    </div>
  );
}

export function RemoveCreatorAdmin({ id, campaignId }: { id: string; campaignId: string }) {
  const [state, action, pending] = useActionState(removeCreatorAdmin, {} as CampaignState);
  const [open, setOpen] = useState(false);
  if (state.ok) return <span className="text-xs text-danger">Dado de baja.</span>;
  if (!open) return <button type="button" className="btn-ghost px-2 text-xs text-danger" onClick={() => setOpen(true)}>Dar de baja</button>;
  return (
    <form action={action} className="flex flex-wrap items-center gap-1">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="campaign_id" value={campaignId} />
      <label className="sr-only" htmlFor={`rm-${id}`}>Motivo de la baja (lo verá el creador)</label>
      <input id={`rm-${id}`} name="reason" className="input max-w-64 text-xs" placeholder="Motivo (lo verá el creador)" required minLength={3} maxLength={500} />
      <button className="btn-secondary px-3 text-xs text-danger" disabled={pending}>Confirmar baja</button>
      <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setOpen(false)}>Cancelar</button>
      <FormMsg state={state} className="w-full" />
    </form>
  );
}

/** Plazo y formato de un creador dentro (adjustApplicationAdmin): sin límite de veces, también si ya está fuera de plazo. */
export function AdjustApplicationAdmin({ id, campaignId, deadlineLocal, format, formats }: { id: string; campaignId: string; deadlineLocal: string; format: string | null; formats: { value: string; label: string }[] }) {
  const [state, action, pending] = useActionState(adjustApplicationAdmin, {} as CampaignState);
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setOpen(true)}>Cambiar plazo o formato</button>;
  return (
    <form action={action} className="flex w-full flex-wrap items-end gap-2 rounded-lg border border-border bg-background p-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="campaign_id" value={campaignId} />
      <div>
        <label className="label text-xs" htmlFor={`dl-${id}`}>Plazo para entregar (hora de Madrid)</label>
        <input id={`dl-${id}`} name="deadline" type="datetime-local" className="input text-xs" defaultValue={deadlineLocal} />
      </div>
      {formats.length > 1 && (
        <div>
          <label className="label text-xs" htmlFor={`fmt-${id}`}>Formato</label>
          <select id={`fmt-${id}`} name="format" className="input text-xs" defaultValue={format ?? ""}>
            {!format && <option value="">—</option>}
            {formats.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
          </select>
        </div>
      )}
      <button className="btn-secondary px-3 text-xs" disabled={pending}>Guardar</button>
      <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setOpen(false)}>Cerrar</button>
      <FormMsg state={state} className="w-full" />
    </form>
  );
}

/** `canPenalize`: la penalización resta dinero y exige «Mover dinero» (strikeAdmin); sin él, solo avisos. */
export function StrikeAdmin({ creatorId, campaignId, canPenalize = true }: { creatorId: string; campaignId?: string; canPenalize?: boolean }) {
  // Mismo request_id para todos los envíos de esta penalización (doble clic, reintento) hasta que se guarda: un
  // doble envío no resta dos veces (como los bonus y ajustes, #342).
  const requestId = useRef<string | null>(null);
  const [state, action, pending] = useActionState(async (prev: CampaignState, fd: FormData) => {
    requestId.current ??= globalThis.crypto?.randomUUID?.() ?? null;
    if (requestId.current) fd.set("request_id", requestId.current);
    const r = await strikeAdmin(prev, fd);
    if (r.ok) requestId.current = null;
    return r;
  }, {} as CampaignState);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"warning" | "penalty">("warning");
  if (!open) return <button type="button" className="btn-ghost px-2 text-xs text-warn" onClick={() => setOpen(true)}>⚠ Aviso / penalización</button>;
  return (
    <form action={action} className="flex flex-wrap items-center gap-1">
      <input type="hidden" name="creator_id" value={creatorId} />
      {campaignId && <input type="hidden" name="campaign_id" value={campaignId} />}
      <label className="sr-only" htmlFor={`st-kind-${creatorId}`}>Tipo</label>
      <select id={`st-kind-${creatorId}`} name="kind" className="input max-w-36 text-xs" value={kind} onChange={(e) => setKind(e.target.value as "warning" | "penalty")}>
        <option value="warning">Aviso</option>
        <option value="penalty" disabled={!canPenalize}>{canPenalize ? "Penalización (€)" : "Penalización (€): solo puedes consultar, exige «Mover dinero»"}</option>
      </select>
      {kind === "penalty" && <><label className="sr-only" htmlFor={`st-eur-${creatorId}`}>Importe de la penalización</label><input id={`st-eur-${creatorId}`} name="amount_eur" type="number" step="0.01" min="0.01" max="100000" className="input max-w-24 text-xs" placeholder="€" required /></>}
      <label className="sr-only" htmlFor={`st-reason-${creatorId}`}>Motivo (lo verá el creador)</label>
      <input id={`st-reason-${creatorId}`} name="reason" className="input max-w-64 text-xs" placeholder="Motivo (lo verá el creador)" required minLength={3} maxLength={500} />
      {kind === "penalty" ? <ConfirmButton label="Aplicar" danger className="btn-secondary px-3 text-xs" pending={pending} confirmLabel="Sí, penalizar" effect="Se resta ese importe del saldo del creador y se le avisa por correo con el motivo." /> : <button className="btn-secondary px-3 text-xs" disabled={pending}>Aplicar</button>}
      <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setOpen(false)}>Cancelar</button>
      <FormMsg state={state} className="w-full" />
    </form>
  );
}
