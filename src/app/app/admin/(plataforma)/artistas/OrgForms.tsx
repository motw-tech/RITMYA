"use client";
import { keepOnSubmit } from "@/lib/keep-form";
import Link from "next/link";
import { useActionState, useId, useState, useTransition } from "react";
import type { MemberStatus, Organization } from "@/lib/database.types";
import { ORG_TYPES } from "@/lib/org-types";
import { formatNumber } from "@/lib/pricing";
import type { ActionState } from "@/lib/action-state";
import { memberStatusLabel } from "@/lib/admin-labels";
import { FieldError, FormMsg, fieldA11y } from "@/components/app/FormMsg";
import { ConfirmButton } from "@/components/app/ConfirmButton";
import { ForceDeleteNotice } from "@/components/app/ForceDeleteNotice";
import { AccessLinkButton } from "../_shared/AccessLinkButton";
import { createOrganization, deleteOrganization, inviteMember, memberAccessLink, removeMember, setMemberRole, setMemberVideoPermission, updateOrganization } from "./actions";

function Msg({ state }: { state: ActionState }) {
  return <FormMsg state={state.link ? {} : state} okText="Guardado." />;
}

/** Enlace de acceso listo para copiar o mandar por WhatsApp. */
export function LinkResult({ link, name, email, info, orgId }: { link: string; name: string; email: string; info?: string; orgId?: string }) {
  const [copied, setCopied] = useState(false);
  const text = `Hola ${name}, aquí tienes tu acceso al panel de Ritmya (de un solo uso, caduca en 1 hora): ${link}`;
  return (
    <div className="space-y-3 rounded-lg border border-ok/30 bg-ok/5 p-4" role="status">
      <p className="text-sm font-semibold">{name} ({email}) ya puede entrar</p>
      <p className="text-xs text-muted">Enlace de un solo uso: al abrirlo entra sin contraseña y puede crear una desde su cuenta. Si caduca, genera otro desde el equipo. {info}</p>
      <label className="sr-only" htmlFor="access-link">Enlace de acceso</label>
      <textarea id="access-link" readOnly className="input h-20 font-mono text-xs" value={link} onFocus={(e) => e.currentTarget.select()} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary text-xs" onClick={async () => { await navigator.clipboard.writeText(link); setCopied(true); }}>{copied ? "Copiado" : "Copiar enlace"}</button>
        <a className="btn-secondary text-xs" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">Enviar por WhatsApp</a>
        {orgId && <Link href={`/app/admin/artistas/${orgId}`} className="btn-ghost text-xs">Ir a la organización</Link>}
      </div>
    </div>
  );
}

/** `canMoney`: el % de servicio exige «Mover dinero»; sin él el campo va desactivado (no se envía y se queda el que había). */
function OrgFields({ v, internalNote, state, defaultServicePct, canMoney = true }: { v?: Partial<Organization>; internalNote?: string; state: ActionState; defaultServicePct: number; canMoney?: boolean }) {
  const field = (name: string) => ({ id: name, name, ...fieldA11y(state, name) });
  const example = Math.round(3000 * (1 - defaultServicePct / 100));
  return (
    <>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="name">Nombre (artista, sello, distribuidora…)</label>
        <input className="input" {...field("name")} defaultValue={v?.name ?? ""} required />
        <FieldError state={state} name="name" />
      </div>
      <div>
        <label className="label" htmlFor="type">Tipo</label>
        <select className="input" {...field("type")} defaultValue={v?.type ?? "artist"}>
          {ORG_TYPES.map((t) => (<option key={t.value} value={t.value}>{t.label}</option>))}
        </select>
      </div>
      {v && (
        <div>
          <label className="label" htmlFor="status">Estado</label>
          <select className="input" {...field("status")} defaultValue={v.status ?? "active"} aria-describedby="status-help">
            <option value="active">Activa</option>
            <option value="paused">Pausada</option>
          </select>
          <p id="status-help" className="help">Pausada: su equipo no puede gestionar campañas (sí recargar saldo), no entran creadores y no se suben vídeos.</p>
        </div>
      )}
      <div>
        <label className="label" htmlFor="contact_email">Email de contacto (comercial)</label>
        <input className="input" {...field("contact_email")} type="email" defaultValue={v?.contact_email ?? ""} />
        <FieldError state={state} name="contact_email" />
      </div>
      <div>
        <label className="label" htmlFor="contact_phone">Teléfono</label>
        <input className="input" {...field("contact_phone")} defaultValue={v?.contact_phone ?? ""} />
      </div>
      <div>
        <label className="label" htmlFor="website">Web</label>
        <input className="input" {...field("website")} defaultValue={v?.website ?? ""} placeholder="https://" />
        <FieldError state={state} name="website" />
      </div>
      <div>
        <label className="label" htmlFor="spotify_url">Spotify</label>
        <input className="input" {...field("spotify_url")} defaultValue={v?.spotify_url ?? ""} placeholder="https://open.spotify.com/…" />
        <FieldError state={state} name="spotify_url" />
      </div>
      <div>
        <label className="label" htmlFor="instagram_url">Instagram</label>
        <input className="input" {...field("instagram_url")} defaultValue={v?.instagram_url ?? ""} placeholder="https://instagram.com/…" />
        <FieldError state={state} name="instagram_url" />
      </div>
      <div>
        <label className="label" htmlFor="tiktok_url">TikTok</label>
        <input className="input" {...field("tiktok_url")} defaultValue={v?.tiktok_url ?? ""} placeholder="https://tiktok.com/@…" />
        <FieldError state={state} name="tiktok_url" />
      </div>
      <div>
        <label className="label" htmlFor="fiscal_name">Razón social (facturación)</label>
        <input className="input" {...field("fiscal_name")} defaultValue={v?.fiscal_name ?? ""} />
      </div>
      <div>
        <label className="label" htmlFor="fiscal_id">CIF / NIF</label>
        <input className="input" {...field("fiscal_id")} defaultValue={v?.fiscal_id ?? ""} />
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="fiscal_address">Dirección de facturación</label>
        <input className="input" {...field("fiscal_address")} defaultValue={v?.fiscal_address ?? ""} />
      </div>
      <div>
        <label className="label" htmlFor="contract_signed_on">Contrato firmado el</label>
        <input className="input" {...field("contract_signed_on")} type="date" defaultValue={v?.contract_signed_on ?? ""} />
        <FieldError state={state} name="contract_signed_on" />
        <p className="help">Para publicar hacen falta los datos fiscales y una factura pagada o un contrato firmado.</p>
      </div>
      <div>
        <label className="label" htmlFor="contract_ref">Referencia del contrato</label>
        <input className="input" {...field("contract_ref")} defaultValue={v?.contract_ref ?? ""} maxLength={200} />
      </div>
      <div>
        <label className="label" htmlFor="service_pct">Servicio de Ritmya (%)</label>
        <input className="input" {...field("service_pct")} type="number" step="any" min="0" max="90" defaultValue={v?.service_pct ?? defaultServicePct} disabled={!canMoney} />
        <FieldError state={state} name="service_pct" />
        {!canMoney && <p className="help">Solo puedes consultar el % de servicio: cambiarlo exige el permiso «Mover dinero».</p>}
        <p className="help">Se descuenta de cada ingreso{v ? "" : ` (por defecto, el de Parámetros: ${defaultServicePct.toLocaleString("es-ES")} %)`}. Con {defaultServicePct.toLocaleString("es-ES")} %, un ingreso de 3.000 € deja {formatNumber(example)} € de saldo para campañas. Lo ven en «Saldo y facturas».</p>
        {v && <p className="help text-warn">Cámbialo solo al acordarlo con ellos y antes de que ingresen o creen campañas: lo ya guardado (saldo, presupuestos, precios) se les enseña con el % nuevo, así que sus totales cambiarían. Si ya tienen dinero dentro, avisa a desarrollo para recalcularlo.</p>}
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="internal_note">Nota interna (no la ven ellos)</label>
        <textarea className="input min-h-16" {...field("internal_note")} defaultValue={internalNote ?? ""} placeholder="Cómo llegó, quién lleva la cuenta, condiciones acordadas…" />
      </div>
    </>
  );
}

/** Alta: el % de servicio por defecto es el de Parámetros (#175); si la invitación falla, se va a la ficha (#169). */
export function NewOrgForm({ defaultServicePct, canMoney = true, canTeam = true }: { defaultServicePct: number; canMoney?: boolean; canTeam?: boolean }) {
  const [state, action, pending] = useActionState(createOrganization, {} as ActionState);
  if (state.link) return <LinkResult link={state.link} name={state.name ?? ""} email={state.email ?? ""} orgId={state.id} />;
  return (
    <form onSubmit={keepOnSubmit(action)} className="card grid max-w-3xl gap-4 sm:grid-cols-2" noValidate>
      <OrgFields state={state} defaultServicePct={defaultServicePct} canMoney={canMoney} />
      {/* Invitar exige «Organizaciones y equipos»: sin él los campos van desactivados (no se envían). */}
      <fieldset disabled={!canTeam} className="mt-2 rounded-lg border border-dashed border-border p-4 sm:col-span-2">
        <legend className="px-1 text-sm font-semibold">Primera persona del equipo (opcional)</legend>
        <p className="mb-3 text-xs text-muted">{canTeam ? "Se crea su cuenta y te damos un enlace de acceso para mandárselo. Luego puedes invitar a más gente desde la organización." : "Solo puedes consultar: invitar a su equipo exige el permiso «Organizaciones y equipos»."}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="member_name">Nombre y apellidos</label>
            <input className="input" id="member_name" name="member_name" {...fieldA11y(state, "member_name")} />
          </div>
          <div>
            <label className="label" htmlFor="member_email">Email</label>
            <input className="input" id="member_email" name="member_email" type="email" placeholder="email@ejemplo.com" {...fieldA11y(state, "member_email")} />
            <FieldError state={state} name="member_email" />
          </div>
        </div>
      </fieldset>
      {state.confirm && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-warn/40 bg-warn/5 p-3 text-sm sm:col-span-2">
          <span className="text-warn">{state.confirm}</span>
          {/* La confirmación viaja con este botón (keepOnSubmit incluye el botón pulsado): si cambias el nombre y
              pulsas «Crear organización», se vuelve a comprobar el duplicado. */}
          <button className="btn-primary text-xs" name="confirm_duplicate" value="1" disabled={pending}>Sí, crearla</button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button className="btn-primary" disabled={pending}>{pending ? "Creando…" : "Crear organización"}</button>
        <Link href="/app/admin/artistas" className="btn-ghost">Cancelar</Link>
        {!state.confirm && <Msg state={state} />}
      </div>
    </form>
  );
}

/** `readOnly`: admin sin «Gestionar campañas, creadores y vinculaciones» (ve los datos, no los guarda). */
export function EditOrgForm({ org, internalNote, readOnly = false, canMoney = true }: { org: Organization; internalNote: string; readOnly?: boolean; canMoney?: boolean }) {
  const [state, action, pending] = useActionState(updateOrganization, {} as ActionState);
  return (
    <form onSubmit={keepOnSubmit(action)} className="grid gap-4 sm:grid-cols-2" noValidate>
      <input type="hidden" name="id" value={org.id} />
      <fieldset disabled={readOnly} className="contents">
        <OrgFields v={org} internalNote={internalNote} state={state} defaultServicePct={Number(org.service_pct)} canMoney={canMoney} />
      </fieldset>
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <button className="btn-primary" disabled={pending}>{pending ? "Guardando…" : "Guardar"}</button>
          <Msg state={state} />
        </div>
      )}
    </form>
  );
}

/** `hasOwner`: sin responsable activo, la invitación propone «Responsable» por defecto (y lo avisa). */
export function InviteMemberForm({ orgId, hasOwner = true }: { orgId: string; hasOwner?: boolean }) {
  const [state, action, pending] = useActionState(inviteMember, {} as ActionState);
  const uid = useId();
  return (
    <div className="space-y-3">
      {!hasOwner && <p role="status" className="rounded-lg border border-warn/40 bg-warn/5 px-3 py-2 text-xs text-warn">Esta organización no tiene ningún responsable activo: la próxima persona que invites entra como Responsable (puedes cambiarlo).</p>}
      <form onSubmit={keepOnSubmit(action)} className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_130px_auto]">
        <input type="hidden" name="org_id" value={orgId} />
        <label className="sr-only" htmlFor={`${uid}-name`}>Nombre y apellidos</label>
        <input id={`${uid}-name`} className="input" name="full_name" placeholder="Nombre y apellidos" required {...fieldA11y(state, "full_name")} />
        <label className="sr-only" htmlFor={`${uid}-email`}>Email</label>
        <input id={`${uid}-email`} className="input" name="email" type="email" placeholder="email@ejemplo.com" required {...fieldA11y(state, "email")} />
        <label className="sr-only" htmlFor={`${uid}-role`}>Rol</label>
        <select id={`${uid}-role`} className="input" name="role" defaultValue={hasOwner ? "member" : "owner"}>
          <option value="member">Miembro</option>
          <option value="owner">Responsable</option>
        </select>
        <button className="btn-primary text-xs" disabled={pending}>{pending ? "…" : "Invitar"}</button>
        <label className="flex items-center gap-2 text-xs text-muted sm:col-span-4">
          <input type="checkbox" name="can_review_videos" value="1" /> Puede aprobar vídeos (solo para un miembro: el responsable siempre puede; aprobar paga al creador con el presupuesto)
        </label>
        <label className="flex items-center gap-2 text-xs text-muted sm:col-span-4">
          <input type="checkbox" name="send_mail" value="1" /> Enviarle también el enlace por email (necesita Resend configurado)
        </label>
      </form>
      {state.link && <LinkResult link={state.link} name={state.name ?? ""} email={state.email ?? ""} info={state.info} />}
      <Msg state={state} />
    </div>
  );
}

/** `canLink` («Enlaces de acceso») y `canRemove` («Organizaciones y equipos»): sin el permiso no se enseña el botón. */
export function MemberRow({ id, orgId, name, email, role, status, canReviewVideos = false, extra, canLink = true, canRemove = true }: { id: string; orgId: string; name: string; email: string; role: string; status: MemberStatus; canReviewVideos?: boolean; extra?: React.ReactNode; canLink?: boolean; canRemove?: boolean }) {
  const [link, setLink] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const [rState, rAction, rPending] = useActionState(removeMember, {} as ActionState);
  const [roleState, roleAction, rolePending] = useActionState(setMemberRole, {} as ActionState);
  const [videoState, videoAction, videoPending] = useActionState(setMemberVideoPermission, {} as ActionState);
  const nextRole = role === "owner" ? "member" : "owner";
  return (
    // Dos filas: quién es (nombre, etiquetas y email, a todo el ancho) y debajo sus acciones. En una sola fila los botones
    // estrechaban la columna del nombre hasta partir el email letra a letra.
    <li className="py-3 text-sm">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium [overflow-wrap:anywhere]">{name || email}</span>
          <span className="badge bg-border text-xs">{role === "owner" ? "Responsable" : "Miembro"}</span>
          {status !== "active" && <span className="badge bg-warn/15 text-xs text-warn">{memberStatusLabel[status]}</span>}
          {role === "owner" || canReviewVideos ? <span className="badge bg-border text-xs">Aprueba vídeos</span> : <span className="badge bg-border text-xs text-muted">No aprueba vídeos</span>}
        </p>
        {/* Sin nombre, el email ya va arriba: no se repite. */}
        {name && <p className="mt-0.5 text-xs text-muted [overflow-wrap:anywhere]">{email}</p>}
      </div>
      <div className="mt-1.5 -ml-2 flex flex-wrap items-center gap-x-1 gap-y-1">
        {extra}
        {/* Sin email: le lleva directo a crear su contraseña (16/11/2026). */}
        {canLink && <AccessLinkButton email={email} name={name} kind="password" />}
        {link ? (
          <>
            <button type="button" className="btn-ghost px-2 text-xs" onClick={async () => { await navigator.clipboard.writeText(link); setCopied(true); }}>{copied ? "Copiado" : "Copiar enlace"}</button>
            <a className="btn-ghost px-2 text-xs" href={`https://wa.me/?text=${encodeURIComponent(`Hola ${name}, aquí tienes tu acceso al panel de Ritmya (de un solo uso, caduca en 1 hora): ${link}`)}`} target="_blank" rel="noreferrer">WhatsApp</a>
          </>
        ) : canLink && (
          <button type="button" className="btn-ghost px-2 text-xs" disabled={pending} onClick={() => start(async () => { const r = await memberAccessLink(id, orgId); if (r.ok && r.link) setLink(r.link); else setErr(r.error ?? "Error"); })}>
            {pending ? "Generando…" : "Enlace de acceso"}
          </button>
        )}
        {/* Cambiar el rol: mismo permiso que quitar («Organizaciones y equipos»); la base de datos no deja quedarse sin responsable. */}
        {canRemove && status === "active" && (
          <form action={roleAction}>
            <input type="hidden" name="member_id" value={id} />
            <input type="hidden" name="org_id" value={orgId} />
            <ConfirmButton label={nextRole === "owner" ? "Hacer responsable" : "Pasar a miembro"} name="role" value={nextRole} popover className="btn-ghost px-2 text-xs" pending={rolePending} confirmLabel="Sí, cambiar" effect={<>{name || email} pasará a ser {nextRole === "owner" ? "responsable: podrá gestionar el equipo, el dinero y los presupuestos de las campañas" : "miembro: dejará de gestionar el equipo, el dinero y los presupuestos de las campañas"}.</>} />
          </form>
        )}
        {/* Permiso de aprobar vídeos (S3-4): solo para miembros (el responsable siempre puede); mismo permiso de admin que el rol. */}
        {canRemove && role !== "owner" && status !== "removed" && (
          <form action={videoAction}>
            <input type="hidden" name="member_id" value={id} />
            <input type="hidden" name="org_id" value={orgId} />
            <ConfirmButton label={canReviewVideos ? "Quitar permiso de vídeos" : "Dejar aprobar vídeos"} name="can_review_videos" value={canReviewVideos ? "0" : "1"} popover className="btn-ghost px-2 text-xs" pending={videoPending} confirmLabel="Sí, cambiar" effect={<>{name || email} {canReviewVideos ? "dejará de poder aprobar, pedir cambios o rechazar vídeos y decidir publicaciones" : "podrá aprobar, pedir cambios o rechazar vídeos y decidir publicaciones: aprobar paga al creador con el presupuesto de la campaña"}.</>} />
          </form>
        )}
        {canRemove && (
          <form action={rAction}>
            <input type="hidden" name="member_id" value={id} />
            <input type="hidden" name="org_id" value={orgId} />
            <ConfirmButton label="Quitar" danger popover className="btn-ghost px-2 text-xs" pending={rPending} confirmLabel="Sí, quitar" effect={<>{name || email} dejará de ver el panel de la organización. Le avisamos por correo.</>} />
          </form>
        )}
      </div>
      {err && <p role="alert" className="w-full text-xs text-danger">{err}</p>}
      {(rState.error || rState.ok) && <FormMsg state={rState} className="w-full" />}
      {(roleState.error || roleState.ok) && <FormMsg state={roleState} className="w-full" />}
      {(videoState.error || videoState.ok) && <FormMsg state={videoState} className="w-full" />}
    </li>
  );
}

export function DeleteOrgButton({ id, name }: { id: string; name: string }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  // Algo pendiente (campañas, equipo, dinero…): el servidor dice qué y pide una segunda confirmación.
  const [confirm, setConfirm] = useState<string | null>(null);
  const run = (force = false) =>
    start(async () => {
      setErr(null);
      const r = await deleteOrganization(id, force);
      if (r?.confirm && r.force) return setConfirm(r.confirm);
      setConfirm(null);
      if (r?.error) setErr(r.error);
      else if (r?.info) setInfo(r.info);
    });
  return (
    <span className="flex flex-wrap items-center gap-2 text-xs">
      <ConfirmButton label="Borrar organización" danger className="btn-ghost text-xs" pending={pending} confirmLabel="Sí, borrar" effect={<>¿Borrar «{name}» y su equipo? Si tiene campañas, equipo o dinero, te diremos qué antes de seguir.</>} onConfirm={() => run()} />
      {confirm && <ForceDeleteNotice text={confirm} pending={pending} onForce={() => run(true)} onCancel={() => setConfirm(null)} />}
      {err && <span role="alert" className="text-danger">{err}</span>}
      {info && <span role="status" className="w-full text-muted">{info}</span>}
    </span>
  );
}
