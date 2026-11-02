"use client";
import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import type { Campaign } from "@/lib/database.types";
import { CAMPAIGN_STATUS, CAMPAIGN_STATUSES } from "@/lib/org-types";
import { createCampaign, deleteCampaign, setApplicationStatus, setCampaignStatus, updateCampaign, type CampaignState } from "./actions";

function Msg({ state }: { state: CampaignState }) {
  if (state.error) return <p className="text-sm text-danger">{state.error}</p>;
  if (state.ok) return <p className="text-sm text-ok">Guardado.{state.info ? ` ${state.info}` : ""}</p>;
  return null;
}

function Fields({ v, orgs, lockOrg }: { v?: Partial<Campaign>; orgs: { id: string; name: string }[]; lockOrg?: string }) {
  return (
    <>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="org_id">Organización (artista, sello, distribuidora)</label>
        {lockOrg ? (
          <>
            <input type="hidden" name="org_id" value={lockOrg} />
            <p className="py-2 text-sm font-medium">{orgs.find((o) => o.id === lockOrg)?.name ?? lockOrg}</p>
          </>
        ) : (
          <select className="input" id="org_id" name="org_id" defaultValue={v?.org_id ?? ""} required>
            <option value="">Elige…</option>
            {orgs.map((o) => (<option key={o.id} value={o.id}>{o.name}</option>))}
          </select>
        )}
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
        <label className="label" htmlFor="cover_url">Portada (URL de imagen)</label>
        <input className="input" id="cover_url" name="cover_url" defaultValue={v?.cover_url ?? ""} placeholder="https://…" />
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="brief">Brief para los creadores</label>
        <textarea className="input min-h-32" id="brief" name="brief" defaultValue={v?.brief ?? ""} placeholder="Qué tipo de vídeo, qué parte del sound usar, qué no hacer, hashtags, menciones…" />
      </div>
      <div>
        <label className="label" htmlFor="budget_eur">Presupuesto total (€)</label>
        <input className="input" id="budget_eur" name="budget_eur" type="number" step="1" min="0" defaultValue={v?.budget_cents != null ? v.budget_cents / 100 : ""} />
      </div>
      <div>
        <label className="label" htmlFor="price_per_video_eur">Precio orientativo por vídeo (€)</label>
        <input className="input" id="price_per_video_eur" name="price_per_video_eur" type="number" step="1" min="0" defaultValue={v?.price_per_video_cents != null ? v.price_per_video_cents / 100 : ""} />
        <p className="help">Si lo dejas vacío, cada creador cobra su precio fijado.</p>
      </div>
      <div>
        <label className="label" htmlFor="max_creators">Nº máximo de creadores</label>
        <input className="input" id="max_creators" name="max_creators" type="number" min="0" defaultValue={v?.max_creators ?? ""} />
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

export function NewCampaignForm({ orgs, orgId }: { orgs: { id: string; name: string }[]; orgId?: string }) {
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

export function EditCampaignForm({ campaign, orgs }: { campaign: Campaign; orgs: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(updateCampaign, {} as CampaignState);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="id" value={campaign.id} />
      <Fields v={campaign} orgs={orgs} />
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

export function ApplicationButtons({ id, campaignId, status }: { id: string; campaignId: string; status: string }) {
  const [state, action, pending] = useActionState(setApplicationStatus, {} as CampaignState);
  return (
    <form action={action} className="flex items-center gap-1">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="campaign_id" value={campaignId} />
      {status !== "accepted" && <button name="status" value="accepted" className="btn-primary px-3 text-xs" disabled={pending}>Aceptar</button>}
      {status !== "rejected" && <button name="status" value="rejected" className="btn-ghost px-2 text-xs text-danger" disabled={pending}>Rechazar</button>}
      {status !== "requested" && <button name="status" value="requested" className="btn-ghost px-2 text-xs" disabled={pending}>Deshacer</button>}
      {state.error && <span className="text-xs text-danger">{state.error}</span>}
      {state.info && <span className="text-xs text-ok">{state.info}</span>}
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
