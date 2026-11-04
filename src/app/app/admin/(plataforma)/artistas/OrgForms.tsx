"use client";
import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import type { Organization } from "@/lib/database.types";
import { ORG_TYPES } from "@/lib/org-types";
import { createOrganization, deleteOrganization, inviteMember, memberAccessLink, removeMember, updateOrganization, type OrgState } from "./actions";

function Msg({ state }: { state: OrgState }) {
  if (state.error) return <p className="text-sm text-danger">{state.error}</p>;
  if (state.ok && !state.link) return <p className="text-sm text-ok">Guardado.{state.info ? ` ${state.info}` : ""}</p>;
  return null;
}

/** Enlace de acceso listo para copiar o mandar por WhatsApp. */
export function LinkResult({ link, name, email, info, orgId }: { link: string; name: string; email: string; info?: string; orgId?: string }) {
  const [copied, setCopied] = useState(false);
  const text = `Hola ${name}, aquí tienes tu acceso al panel de Viralizamos (de un solo uso, caduca en 1 hora): ${link}`;
  return (
    <div className="space-y-3 rounded-lg border border-ok/30 bg-ok/5 p-4">
      <p className="text-sm font-semibold">{name} ({email}) ya puede entrar</p>
      <p className="text-xs text-muted">Enlace de un solo uso: al abrirlo entra sin contraseña y puede crear una desde su cuenta. Si caduca, genera otro desde el equipo. {info}</p>
      <textarea readOnly className="input h-20 font-mono text-xs" value={link} onFocus={(e) => e.currentTarget.select()} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary text-xs" onClick={async () => { await navigator.clipboard.writeText(link); setCopied(true); }}>{copied ? "Copiado" : "Copiar enlace"}</button>
        <a className="btn-secondary text-xs" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">Enviar por WhatsApp</a>
        {orgId && <Link href={`/app/admin/artistas/${orgId}`} className="btn-ghost text-xs">Ir a la organización</Link>}
      </div>
    </div>
  );
}

function OrgFields({ v, internalNote }: { v?: Partial<Organization>; internalNote?: string }) {
  return (
    <>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="name">Nombre (artista, sello, distribuidora…)</label>
        <input className="input" id="name" name="name" defaultValue={v?.name ?? ""} required />
      </div>
      <div>
        <label className="label" htmlFor="type">Tipo</label>
        <select className="input" id="type" name="type" defaultValue={v?.type ?? "artist"}>
          {ORG_TYPES.map((t) => (<option key={t.value} value={t.value}>{t.label}</option>))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="contact_email">Email de contacto (comercial)</label>
        <input className="input" id="contact_email" name="contact_email" type="email" defaultValue={v?.contact_email ?? ""} />
      </div>
      <div>
        <label className="label" htmlFor="contact_phone">Teléfono</label>
        <input className="input" id="contact_phone" name="contact_phone" defaultValue={v?.contact_phone ?? ""} />
      </div>
      <div>
        <label className="label" htmlFor="website">Web</label>
        <input className="input" id="website" name="website" defaultValue={v?.website ?? ""} placeholder="https://" />
      </div>
      <div>
        <label className="label" htmlFor="spotify_url">Spotify</label>
        <input className="input" id="spotify_url" name="spotify_url" defaultValue={v?.spotify_url ?? ""} placeholder="https://open.spotify.com/…" />
      </div>
      <div>
        <label className="label" htmlFor="instagram_url">Instagram</label>
        <input className="input" id="instagram_url" name="instagram_url" defaultValue={v?.instagram_url ?? ""} placeholder="https://instagram.com/…" />
      </div>
      <div>
        <label className="label" htmlFor="tiktok_url">TikTok</label>
        <input className="input" id="tiktok_url" name="tiktok_url" defaultValue={v?.tiktok_url ?? ""} placeholder="https://tiktok.com/@…" />
      </div>
      <div>
        <label className="label" htmlFor="fiscal_name">Razón social (facturación)</label>
        <input className="input" id="fiscal_name" name="fiscal_name" defaultValue={v?.fiscal_name ?? ""} />
      </div>
      <div>
        <label className="label" htmlFor="fiscal_id">CIF / NIF</label>
        <input className="input" id="fiscal_id" name="fiscal_id" defaultValue={v?.fiscal_id ?? ""} />
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="fiscal_address">Dirección de facturación</label>
        <input className="input" id="fiscal_address" name="fiscal_address" defaultValue={v?.fiscal_address ?? ""} />
      </div>
      <div>
        <label className="label" htmlFor="service_pct">Servicio de Viralizamos (%)</label>
        <input className="input" id="service_pct" name="service_pct" type="number" step="0.5" min="0" max="90" defaultValue={v?.service_pct ?? 20} />
        <p className="help">Se descuenta de cada ingreso. Con 20 %, un ingreso de 3.000 € deja 2.400 € de saldo para campañas. Lo ven en «Saldo y facturas».</p>
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="internal_note">Nota interna (no la ven ellos)</label>
        <textarea className="input min-h-16" id="internal_note" name="internal_note" defaultValue={internalNote ?? ""} placeholder="Cómo llegó, quién lleva la cuenta, condiciones acordadas…" />
      </div>
    </>
  );
}

export function NewOrgForm() {
  const [state, action, pending] = useActionState(createOrganization, {} as OrgState);
  if (state.link) return <LinkResult link={state.link} name={state.name ?? ""} email={state.email ?? ""} orgId={state.info} />;
  return (
    <form action={action} className="card grid max-w-3xl gap-4 sm:grid-cols-2">
      <OrgFields />
      <div className="sm:col-span-2 mt-2 rounded-lg border border-dashed border-border p-4">
        <p className="mb-2 text-sm font-semibold">Primera persona del equipo (opcional)</p>
        <p className="mb-3 text-xs text-muted">Se crea su cuenta y te damos un enlace de acceso para mandárselo. Luego puedes invitar a más gente desde la organización.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <input className="input" name="member_name" placeholder="Nombre y apellidos" />
          <input className="input" name="member_email" type="email" placeholder="email@ejemplo.com" />
        </div>
      </div>
      <div className="flex items-center gap-3 sm:col-span-2">
        <button className="btn-primary" disabled={pending}>{pending ? "Creando…" : "Crear organización"}</button>
        <Link href="/app/admin/artistas" className="btn-ghost">Cancelar</Link>
        <Msg state={state} />
      </div>
    </form>
  );
}

export function EditOrgForm({ org, internalNote }: { org: Organization; internalNote: string }) {
  const [state, action, pending] = useActionState(updateOrganization, {} as OrgState);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="id" value={org.id} />
      <OrgFields v={org} internalNote={internalNote} />
      <div className="flex items-center gap-3 sm:col-span-2">
        <button className="btn-primary" disabled={pending}>{pending ? "Guardando…" : "Guardar"}</button>
        <Msg state={state} />
      </div>
    </form>
  );
}

export function InviteMemberForm({ orgId }: { orgId: string }) {
  const [state, action, pending] = useActionState(inviteMember, {} as OrgState);
  return (
    <div className="space-y-3">
      <form action={action} className="grid gap-2 sm:grid-cols-[1fr_1fr_130px_auto]">
        <input type="hidden" name="org_id" value={orgId} />
        <input className="input" name="full_name" placeholder="Nombre y apellidos" required />
        <input className="input" name="email" type="email" placeholder="email@ejemplo.com" required />
        <select className="input" name="role" defaultValue="member">
          <option value="member">Miembro</option>
          <option value="owner">Responsable</option>
        </select>
        <button className="btn-primary text-xs" disabled={pending}>{pending ? "…" : "Invitar"}</button>
        <label className="flex items-center gap-2 text-xs text-muted sm:col-span-4">
          <input type="checkbox" name="send_mail" value="1" /> Enviarle también el enlace por email (necesita Resend configurado)
        </label>
      </form>
      {state.link && <LinkResult link={state.link} name={state.name ?? ""} email={state.email ?? ""} info={state.info} />}
      <Msg state={state} />
    </div>
  );
}

export function MemberRow({ id, orgId, name, email, role, status, extra }: { id: string; orgId: string; name: string; email: string; role: string; status: string; extra?: React.ReactNode }) {
  const [link, setLink] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const [rState, rAction, rPending] = useActionState(removeMember, {} as OrgState);
  return (
    <li className="flex flex-wrap items-center gap-2 py-2 text-sm">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{name || email} <span className="badge ml-1 bg-border text-xs">{role === "owner" ? "Responsable" : "Miembro"}</span>{status !== "active" && <span className="badge ml-1 bg-warn/15 text-warn">{status}</span>}</p>
        <p className="text-xs text-muted">{email}</p>
      </div>
      {extra}
      {link ? (
        <>
          <button type="button" className="btn-ghost px-2 text-xs" onClick={async () => { await navigator.clipboard.writeText(link); setCopied(true); }}>{copied ? "Copiado" : "Copiar enlace"}</button>
          <a className="btn-ghost px-2 text-xs" href={`https://wa.me/?text=${encodeURIComponent(`Hola ${name}, aquí tienes tu acceso al panel de Viralizamos (de un solo uso, caduca en 1 hora): ${link}`)}`} target="_blank" rel="noreferrer">WhatsApp</a>
        </>
      ) : (
        <button type="button" className="btn-ghost px-2 text-xs" disabled={pending} onClick={() => start(async () => { const r = await memberAccessLink(id); if (r.ok && r.link) setLink(r.link); else setErr(r.error ?? "Error"); })}>
          {pending ? "Generando…" : "Enlace de acceso"}
        </button>
      )}
      <form action={rAction}>
        <input type="hidden" name="member_id" value={id} />
        <input type="hidden" name="org_id" value={orgId} />
        <button className="btn-ghost px-2 text-xs text-danger" disabled={rPending}>Quitar</button>
      </form>
      {(err || rState.error) && <p className="w-full text-xs text-danger">{err ?? rState.error}</p>}
    </li>
  );
}

export function DeleteOrgButton({ id, name }: { id: string; name: string }) {
  const [arm, setArm] = useState(false);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  if (!arm) return <button type="button" className="btn-ghost text-xs text-danger" onClick={() => setArm(true)}>Borrar organización</button>;
  return (
    <span className="flex items-center gap-2 text-xs">
      <span className="text-muted">¿Borrar “{name}” con su equipo y campañas?</span>
      <button type="button" className="btn-secondary text-xs text-danger" disabled={pending} onClick={() => start(async () => { const r = await deleteOrganization(id); if (r?.error) setErr(r.error); })}>{pending ? "Borrando…" : "Sí, borrar"}</button>
      <button type="button" className="btn-ghost text-xs" onClick={() => setArm(false)}>No</button>
      {err && <span className="text-danger">{err}</span>}
    </span>
  );
}
