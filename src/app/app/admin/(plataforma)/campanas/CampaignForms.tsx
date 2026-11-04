"use client";
import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import type { Campaign } from "@/lib/database.types";
import { CAMPAIGN_STATUS, CAMPAIGN_STATUSES } from "@/lib/org-types";
import { createCampaign, decideApplicationAdmin, deleteCampaign, duplicateCampaign, removeCreatorAdmin, reviewVideoAdmin, setCampaignStatus, strikeAdmin, updateCampaign, type CampaignState } from "./actions";
import { Icon } from "@/components/app/icons";
import { formatMoney } from "@/lib/pricing";

function Msg({ state }: { state: CampaignState }) {
  if (state.error) return <p className="text-sm text-danger">{state.error}</p>;
  if (state.ok) return <p className="text-sm text-ok">Guardado.{state.info ? ` ${state.info}` : ""}</p>;
  return null;
}

type OrgOption = { id: string; name: string; balance_cents?: number };

function Fields({ v, orgs, lockOrg, lockReason, money }: { v?: Partial<Campaign>; orgs: OrgOption[]; lockOrg?: string; lockReason?: string; money?: { spent_cents: number } }) {
  const [orgId, setOrgId] = useState(lockOrg ?? v?.org_id ?? "");
  const [budget, setBudget] = useState(v?.budget_cents != null ? String(v.budget_cents / 100) : "");
  const balance = orgs.find((o) => o.id === orgId)?.balance_cents;
  const budgetCents = budget === "" ? null : Math.round(Number(budget) * 100);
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
      <div className="sm:col-span-2">
        <label className="label" htmlFor="name">Nombre de la campaña</label>
        <input className="input" id="name" name="name" defaultValue={v?.name ?? ""} placeholder="Ej.: Lanzamiento «Una vuelta»" required />
      </div>
      <div>
        <label className="label" htmlFor="artist_name">Artista</label>
        <input className="input" id="artist_name" name="artist_name" defaultValue={v?.artist_name ?? ""} />
      </div>
      <div>
        <label className="label" htmlFor="song_title">Canción</label>
        <input className="input" id="song_title" name="song_title" defaultValue={v?.song_title ?? ""} />
      </div>
      <div>
        <label className="label" htmlFor="sound_url">Enlace al sound de TikTok</label>
        <input className="input" id="sound_url" name="sound_url" defaultValue={v?.sound_url ?? ""} placeholder="https://www.tiktok.com/music/…" />
      </div>
      <div>
        <label className="label" htmlFor="cover_url">Portada (URL de imagen o GIF)</label>
        <input className="input" id="cover_url" name="cover_url" defaultValue={v?.cover_url ?? ""} placeholder="https://…" />
      </div>
      <div>
        <label className="label" htmlFor="cover_video_url">Vídeo de portada (URL mp4, opcional)</label>
        <input className="input" id="cover_video_url" name="cover_video_url" defaultValue={v?.cover_video_url ?? ""} placeholder="https://…/clip.mp4" />
        <p className="help">10–12 s en bucle, sin sonido. Si lo pones, sustituye a la imagen en la página de la campaña.</p>
      </div>
      <div>
        <label className="label" htmlFor="material_url">Material (carpeta de Drive, Dropbox…)</label>
        <input className="input" id="material_url" name="material_url" defaultValue={v?.material_url ?? ""} placeholder="https://drive.google.com/…" />
      </div>
      <div>
        <label className="label" htmlFor="hashtags">Hashtags obligatorios</label>
        <input className="input" id="hashtags" name="hashtags" defaultValue={(v?.hashtags ?? []).map((h) => `#${h}`).join(" ")} placeholder="#viralizamos #nombredelacancion" />
        <p className="help">Se comprueban al verificar el enlace de cada vídeo publicado.</p>
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="brief">Brief para los creadores</label>
        <textarea className="input min-h-32" id="brief" name="brief" defaultValue={v?.brief ?? ""} placeholder="Qué tipo de vídeo, qué parte del sound usar, qué no hacer, hashtags, menciones…" />
      </div>
      <div>
        <label className="label" htmlFor="budget_eur">Bolsa para creadores (€)</label>
        <input className="input" id="budget_eur" name="budget_eur" type="number" step="1" min="0" value={budget} onChange={(e) => setBudget(e.target.value)} />
        <p className="help">Va íntegra a creadores: cada vídeo aprobado descuenta exactamente su precio. El servicio de Viralizamos ya se cobró en el ingreso de la organización. Sin bolsa, el único límite es el saldo de la organización.</p>
        {money && money.spent_cents > 0 && <p className="help">Ya gastado: {formatMoney(money.spent_cents)} (la bolsa no puede ser menor).</p>}
        {budgetCents != null && balance != null && budgetCents > balance && <p className="help text-warn">La bolsa supera el saldo actual de la organización ({formatMoney(balance)}): los vídeos solo se podrán aprobar mientras haya saldo.</p>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="suggested_min_eur">Orientación mín. por vídeo (€)</label>
          <input className="input" id="suggested_min_eur" name="suggested_min_eur" type="number" step="1" min="0" defaultValue={v?.suggested_min_cents != null ? v.suggested_min_cents / 100 : ""} />
        </div>
        <div>
          <label className="label" htmlFor="suggested_max_eur">Orientación máx. por vídeo (€)</label>
          <input className="input" id="suggested_max_eur" name="suggested_max_eur" type="number" step="1" min="0" defaultValue={v?.suggested_max_cents != null ? v.suggested_max_cents / 100 : ""} />
          <p className="help">Solo informa al creador; él propone su precio.</p>
        </div>
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="rules">Reglas (una por línea)</label>
        <textarea className="input min-h-20" id="rules" name="rules" defaultValue={v?.rules ?? ""} placeholder={"Vídeo con tu cara\nUsar el sound completo sin cortar\nEtiquetar a @artista"} />
      </div>
      <div className="grid grid-cols-3 gap-3 sm:col-span-2">
        <div>
          <label className="label" htmlFor="max_creators">Máx. creadores</label>
          <input className="input" id="max_creators" name="max_creators" type="number" min="0" defaultValue={v?.max_creators ?? ""} />
        </div>
        <div>
          <label className="label" htmlFor="max_videos_per_creator">Máx. vídeos por creador</label>
          <input className="input" id="max_videos_per_creator" name="max_videos_per_creator" type="number" min="0" defaultValue={v?.max_videos_per_creator ?? ""} />
        </div>
        <div>
          <label className="label" htmlFor="delivery_days">Plazo del primer vídeo</label>
          <select className="input" id="delivery_days" name="delivery_days" defaultValue={v?.delivery_days ?? 7}>
            {[[1, "24 horas"], [2, "48 horas"], [3, "3 días"], [5, "5 días"], [7, "1 semana"], [10, "10 días"], [14, "2 semanas"], [30, "1 mes"]].map(([d, l]) => (<option key={d} value={d}>{l}</option>))}
          </select>
          <p className="help">Desde que se acepta al creador.</p>
        </div>
      </div>
      <div>
        <label className="label" htmlFor="status">Estado</label>
        <select className="input" id="status" name="status" defaultValue={v?.status ?? "pending_approval"}>
          {CAMPAIGN_STATUSES.map((st) => (<option key={st} value={st}>{CAMPAIGN_STATUS[st].label}</option>))}
        </select>
        <p className="help">«Esperando aprobación» avisa por email al equipo de la organización.</p>
      </div>
      <div>
        <label className="label" htmlFor="start_date">Inicio</label>
        <input className="input" id="start_date" name="start_date" type="date" defaultValue={v?.start_date ?? ""} />
      </div>
      <div>
        <label className="label" htmlFor="end_date">Fin</label>
        <input className="input" id="end_date" name="end_date" type="date" defaultValue={v?.end_date ?? ""} />
      </div>
    </>
  );
}

export function NewCampaignForm({ orgs, orgId }: { orgs: OrgOption[]; orgId?: string }) {
  const [state, action, pending] = useActionState(createCampaign, {} as CampaignState);
  return (
    <form action={action} className="card grid max-w-3xl gap-4 sm:grid-cols-2">
      <Fields orgs={orgs} lockOrg={orgId} />
      <div className="flex items-center gap-3 sm:col-span-2">
        <button className="btn-primary" disabled={pending}>{pending ? "Creando…" : "Crear campaña"}</button>
        <Link href="/app/admin/campanas" className="btn-ghost">Cancelar</Link>
        <Msg state={state} />
      </div>
    </form>
  );
}

/** `orgLocked`: la campaña ya tiene propuestas aceptadas o cargos, así que no puede cambiar de organización (#163). */
export function EditCampaignForm({ campaign, orgs, orgLocked, spentCents }: { campaign: Campaign; orgs: OrgOption[]; orgLocked: boolean; spentCents: number }) {
  const [state, action, pending] = useActionState(updateCampaign, {} as CampaignState);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="id" value={campaign.id} />
      <Fields v={campaign} orgs={orgs} lockOrg={orgLocked ? campaign.org_id : undefined} lockReason={orgLocked ? "Tiene creadores aceptados o cargos: no puede cambiar de organización." : undefined} money={{ spent_cents: spentCents }} />
      <div className="flex items-center gap-3 sm:col-span-2">
        <button className="btn-primary" disabled={pending}>{pending ? "Guardando…" : "Guardar cambios"}</button>
        <Msg state={state} />
      </div>
    </form>
  );
}

export function StatusButtons({ id, status }: { id: string; status: Campaign["status"] }) {
  const [state, action, pending] = useActionState(setCampaignStatus, {} as CampaignState);
  const next: { to: Campaign["status"]; label: string; cls?: string }[] = [];
  if (status === "draft") next.push({ to: "pending_approval", label: "Enviar a aprobar" });
  if (status === "pending_approval") next.push({ to: "approved", label: "Aprobar yo mismo" });
  if (status === "approved" || status === "paused") next.push({ to: "active", label: "Poner en marcha" });
  if (status === "active") next.push({ to: "paused", label: "Pausar" }, { to: "finished", label: "Terminar" });
  if (status !== "cancelled" && status !== "finished") next.push({ to: "cancelled", label: "Cancelar", cls: "text-danger" });
  if (status === "cancelled" || status === "finished") next.push({ to: "draft", label: "Reabrir como borrador" });
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      {next.map((n) => (
        <button key={n.to} name="status" value={n.to} className={`btn-secondary text-xs ${n.cls ?? ""}`} disabled={pending}>{n.label}</button>
      ))}
      <Msg state={state} />
    </form>
  );
}

export function ApplicationDecision({ id, campaignId, status }: { id: string; campaignId: string; status: string }) {
  const [state, action, pending] = useActionState(decideApplicationAdmin, {} as CampaignState);
  const [counter, setCounter] = useState(false);
  if (status !== "requested" && status !== "countered") return state.error ? <span className="text-xs text-danger">{state.error}</span> : null;
  return (
    <form action={action} className="flex flex-wrap items-center gap-1">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="campaign_id" value={campaignId} />
      {!counter ? (
        <>
          <button name="action" value="accept" className="btn-primary px-3 text-xs" disabled={pending}>Aceptar</button>
          <button type="button" className="btn-secondary px-3 text-xs" onClick={() => setCounter(true)}>Contraoferta</button>
          <button name="action" value="reject" className="btn-ghost px-2 text-xs text-danger" disabled={pending}>Rechazar</button>
        </>
      ) : (
        <>
          <input name="counter_eur" type="number" min="1" className="input max-w-24 text-xs" placeholder="€" required />
          <input name="note" className="input max-w-40 text-xs" placeholder="Nota (opcional)" />
          <button name="action" value="counter" className="btn-primary px-3 text-xs" disabled={pending}>Enviar</button>
          <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setCounter(false)}>Cancelar</button>
        </>
      )}
      {state.error && <span className="text-xs text-danger">{state.error}</span>}
    </form>
  );
}

export function VideoReview({ id, campaignId, status, priceLabel }: { id: string; campaignId: string; status: string; priceLabel?: string }) {
  const [state, action, pending] = useActionState(reviewVideoAdmin, {} as CampaignState);
  if (status !== "submitted" && status !== "changes_requested") return state.info ? <span className="text-xs text-ok">{state.info}</span> : null;
  return (
    <form action={action} className="flex flex-wrap items-center gap-1">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="campaign_id" value={campaignId} />
      <input name="comment" className="input max-w-52 text-xs" placeholder="Comentario para el creador" />
      <button name="status" value="approved" className="btn-primary px-3 text-xs" disabled={pending || !priceLabel} title={priceLabel ? undefined : "Sin propuesta aceptada: no se puede aprobar"}>Aprobar y pagar{priceLabel ? ` ${priceLabel}` : ""}</button>
      <button name="status" value="changes_requested" className="btn-secondary px-3 text-xs" disabled={pending}>Pedir cambios</button>
      <button name="status" value="rejected" className="btn-ghost px-2 text-xs text-danger" disabled={pending}>Rechazar</button>
      {state.error && <span className="w-full text-xs text-danger">{state.error}</span>}
      {state.ok && <span className="w-full text-xs text-ok">Hecho. {state.info}</span>}
    </form>
  );
}

export function DeleteCampaignButton({ id, name }: { id: string; name: string }) {
  const [arm, setArm] = useState(false);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  if (!arm) return <button type="button" className="btn-ghost text-xs text-danger" onClick={() => setArm(true)}>Borrar campaña</button>;
  return (
    <span className="flex items-center gap-2 text-xs">
      <span className="text-muted">¿Borrar “{name}”?</span>
      <button type="button" className="btn-secondary text-xs text-danger" disabled={pending} onClick={() => start(async () => { const r = await deleteCampaign(id); if (r?.error) setErr(r.error); })}>{pending ? "Borrando…" : "Sí, borrar"}</button>
      <button type="button" className="btn-ghost text-xs" onClick={() => setArm(false)}>No</button>
      {err && <span className="text-danger">{err}</span>}
    </span>
  );
}

export function CampaignRowActions({ id, name, status }: { id: string; name: string; status: Campaign["status"] }) {
  const [state, action, pending] = useActionState(setCampaignStatus, {} as CampaignState);
  const [dupPending, startDup] = useTransition();
  const [arm, setArm] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [delPending, startDel] = useTransition();
  return (
    <div className="flex items-center justify-end gap-1">
      {(status === "active" || status === "paused") && (
        <form action={action}>
          <input type="hidden" name="id" value={id} />
          <button name="status" value={status === "active" ? "paused" : "active"} className="rounded-lg p-1.5 text-muted hover:bg-foreground/5 hover:text-foreground" title={status === "active" ? "Pausar" : "Reanudar"} disabled={pending}>
            <Icon name={status === "active" ? "clock" : "campaigns"} size={16} />
          </button>
        </form>
      )}
      <button type="button" className="rounded-lg p-1.5 text-muted hover:bg-foreground/5 hover:text-foreground" title="Duplicar" disabled={dupPending} onClick={() => startDup(async () => { const r = await duplicateCampaign(id); if (r?.error) setErr(r.error); })}>
        <Icon name="copy" size={16} />
      </button>
      {!arm ? (
        <button type="button" className="rounded-lg p-1.5 text-muted hover:bg-danger/10 hover:text-danger" title="Borrar" onClick={() => setArm(true)}>
          <Icon name="trash" size={16} />
        </button>
      ) : (
        <span className="flex items-center gap-1 text-xs">
          <span className="text-muted">¿Borrar «{name}»?</span>
          <button type="button" className="btn-secondary px-2 text-xs text-danger" disabled={delPending} onClick={() => startDel(async () => { const r = await deleteCampaign(id); if (r?.error) setErr(r.error); })}>Sí</button>
          <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setArm(false)}>No</button>
        </span>
      )}
      {(err || state.error) && <span className="text-xs text-danger">{err ?? state.error}</span>}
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
      <input name="reason" className="input max-w-64 text-xs" placeholder="Motivo (lo verá el creador)" required />
      <button className="btn-secondary px-3 text-xs text-danger" disabled={pending}>Confirmar baja</button>
      <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setOpen(false)}>Cancelar</button>
      {state.error && <span className="text-xs text-danger">{state.error}</span>}
    </form>
  );
}

export function StrikeAdmin({ creatorId, campaignId }: { creatorId: string; campaignId?: string }) {
  const [state, action, pending] = useActionState(strikeAdmin, {} as CampaignState);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"warning" | "penalty">("warning");
  if (!open) return <button type="button" className="btn-ghost px-2 text-xs text-warn" onClick={() => setOpen(true)}>⚠ Aviso / penalización</button>;
  return (
    <form action={action} className="flex flex-wrap items-center gap-1">
      <input type="hidden" name="creator_id" value={creatorId} />
      {campaignId && <input type="hidden" name="campaign_id" value={campaignId} />}
      <select name="kind" className="input max-w-36 text-xs" value={kind} onChange={(e) => setKind(e.target.value as "warning" | "penalty")}>
        <option value="warning">Aviso</option>
        <option value="penalty">Penalización (€)</option>
      </select>
      {kind === "penalty" && <input name="amount_eur" type="number" step="0.01" min="0" className="input max-w-24 text-xs" placeholder="€" required />}
      <input name="reason" className="input max-w-64 text-xs" placeholder="Motivo (lo verá el creador)" required />
      <button className="btn-secondary px-3 text-xs" disabled={pending}>Aplicar</button>
      <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setOpen(false)}>Cancelar</button>
      {state.error && <span className="text-xs text-danger">{state.error}</span>}
      {state.ok && <span className="text-xs text-ok">Hecho. {state.info}</span>}
    </form>
  );
}
