"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Organization } from "@/lib/database.types";
import { inviteTeammate, removeTeammate, requestTeammate, setTeammateRole, setTeammateVideoPermission, updateMyOrg } from "../actions";
import { READ_ONLY_HINT, ResultMsg, usePanel } from "../PanelContext";

type Msg = { ok: boolean; text: string } | null;

/** Solo los campos que se editan: nada interno (service_pct, created_by…) viaja al navegador (#72). */
export type OrgEditable = Pick<Organization, "id" | "name" | "spotify_url" | "instagram_url" | "tiktok_url" | "website" | "contact_email" | "contact_phone" | "fiscal_name" | "fiscal_id" | "fiscal_address">;

const LIMITS = { name: 120, url: 300, contact_email: 200, contact_phone: 40, fiscal_name: 200, fiscal_id: 40, fiscal_address: 300 };

/** Datos de la organización: solo los cambia el responsable (#148). Los demás ven los públicos; el contacto y la facturación, solo el responsable (SEC-03). */
export function OrgDataForm({ org, canEdit }: { org: OrgEditable; canEdit: boolean }) {
  const { readOnly, flash } = usePanel();
  const [v, setV] = useState({
    name: org.name,
    spotify_url: org.spotify_url ?? "",
    instagram_url: org.instagram_url ?? "",
    tiktok_url: org.tiktok_url ?? "",
    website: org.website ?? "",
    contact_email: org.contact_email ?? "",
    contact_phone: org.contact_phone ?? "",
    fiscal_name: org.fiscal_name ?? "",
    fiscal_id: org.fiscal_id ?? "",
    fiscal_address: org.fiscal_address ?? "",
  });
  const set = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }));
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const disabled = readOnly || !canEdit || pending;
  const field = (k: keyof typeof v, label: string, max: number, type = "text", placeholder?: string, help?: string) => (
    <div>
      <label className="label" htmlFor={k}>{label}</label>
      <input id={k} type={type} className="input" value={v[k]} maxLength={max} onChange={(e) => set({ [k]: e.target.value } as Partial<typeof v>)} placeholder={placeholder} aria-describedby={help ? `${k}-help` : undefined} />
      {help && <p id={`${k}-help`} className="help">{help}</p>}
    </div>
  );
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await updateMyOrg({ org_id: org.id, ...v });
          if (r.ok) {
            setMsg(null);
            flash({ ok: true, text: r.info ?? "Guardado." });
          } else setMsg({ ok: false, text: r.error ?? "Error" });
        });
      }}
    >
      <fieldset disabled={disabled} className="contents">
        <div className="sm:col-span-2">{field("name", "Nombre", LIMITS.name)}</div>
        {canEdit && field("contact_email", "Email de contacto", LIMITS.contact_email, "email")}
        {canEdit && field("contact_phone", "Teléfono", LIMITS.contact_phone, "tel", "+34 600 000 000")}
        {field("website", "Web", LIMITS.url, "text", "tuweb.com")}
        {field("spotify_url", "Spotify", LIMITS.url, "text", "open.spotify.com/…")}
        {field("instagram_url", "Instagram", LIMITS.url, "text", "instagram.com/…")}
        {field("tiktok_url", "TikTok", LIMITS.url, "text", "tiktok.com/@…")}
        {canEdit && (
          <>
            <div className="mt-2 border-t border-border pt-3 sm:col-span-2"><p className="text-xs font-medium text-muted">Facturación</p></div>
            {field("fiscal_name", "Razón social", LIMITS.fiscal_name)}
            {field("fiscal_id", "CIF / NIF", LIMITS.fiscal_id, "text", "B12345678", "Sale en las facturas de Ritmya. Si no es español, con el código del país delante (p. ej. FR12345678901).")}
            <div className="sm:col-span-2">{field("fiscal_address", "Dirección", LIMITS.fiscal_address)}</div>
          </>
        )}
      </fieldset>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        {canEdit && !readOnly && <button className="btn-primary min-h-11" disabled={disabled} aria-busy={pending}>{pending ? "Guardando…" : "Guardar"}</button>}
        {!canEdit && <p className="text-xs text-muted">Solo el responsable de la organización cambia estos datos y ve los de contacto y facturación.</p>}
        {readOnly && <p className="text-xs text-muted">{READ_ONLY_HINT}.</p>}
        <ResultMsg msg={msg} />
      </div>
    </form>
  );
}

export interface TeamMember {
  id: string;
  email: string;
  full_name: string | null;
  role: "owner" | "member";
  status: "invited" | "active" | "removed";
  /** Permiso de aprobar vídeos (S3-4); el responsable siempre puede. */
  can_review_videos: boolean;
  isMe: boolean;
}

/** Lista del equipo; el responsable cambia roles, activa el permiso de aprobar vídeos y quita a quien se ha ido (#148, S3-4). */
export function TeamList({ orgId, members, canManage }: { orgId: string; members: TeamMember[]; canManage: boolean }) {
  const { readOnly, flash } = usePanel();
  const [arm, setArm] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; error?: string; info?: string }>) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        setMsg(null);
        setArm(null);
        flash({ ok: true, text: r.info ?? "Hecho." });
      } else setMsg({ ok: false, text: r.error ?? "Error" });
    });
  const manage = canManage && !readOnly;
  return (
    <>
      <ul className="divide-y divide-border text-sm">
        {members.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center gap-3 py-2.5">
            <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-full bg-brand/20 text-xs font-bold text-brand">{(m.full_name ?? m.email)[0]?.toUpperCase()}</span>
            <div className="min-w-0 flex-1">
              <p className="font-medium [overflow-wrap:anywhere]">{m.full_name ?? m.email}{m.isMe ? <span className="ml-1 text-xs text-muted">(tú)</span> : null}</p>
              <p className="truncate text-xs text-muted">{m.email}</p>
              {m.role === "member" && (manage && !m.isMe ? (
                <label className="mt-1 flex min-h-11 items-center gap-2 text-xs text-foreground/80">
                  <input type="checkbox" className="accent-[var(--brand)]" checked={m.can_review_videos} disabled={pending} onChange={(e) => { const on = e.target.checked; run(() => setTeammateVideoPermission({ org_id: orgId, member_id: m.id, can_review_videos: on })); }} />
                  Puede aprobar vídeos<span className="sr-only"> ({m.full_name ?? m.email})</span>
                </label>
              ) : (
                <p className="mt-0.5 text-xs text-muted">{m.can_review_videos ? "Puede aprobar vídeos" : "No aprueba vídeos"}</p>
              ))}
            </div>
            {m.status === "invited" && <span className="rounded-full bg-warn/15 px-2 py-0.5 text-[11px] font-semibold text-warn">Invitación pendiente</span>}
            {manage && !m.isMe ? (
              <>
                <label className="sr-only" htmlFor={`role-${m.id}`}>Rol de {m.full_name ?? m.email}</label>
                <select id={`role-${m.id}`} className="input min-h-11 max-w-36 text-xs" value={m.role} disabled={pending} onChange={(e) => {
                  const role = e.target.value as "owner" | "member";
                  // UI-21: hacer responsable da acceso al saldo y al equipo; se confirma antes de guardar.
                  if (role === "owner" && !window.confirm(`¿Hacer responsable a ${m.full_name ?? m.email}? Podrá mover el saldo, contratar servicios y gestionar el equipo.`)) return;
                  run(() => setTeammateRole({ org_id: orgId, member_id: m.id, role }));
                }}>
                  <option value="member">Miembro</option>
                  <option value="owner">Responsable</option>
                </select>
                {arm === m.id ? (
                  <span className="flex items-center gap-1 text-xs">
                    <button type="button" className="btn-secondary min-h-11 text-xs text-danger" disabled={pending} autoFocus onClick={() => run(() => removeTeammate({ org_id: orgId, member_id: m.id }))}>Sí, quitar acceso</button>
                    <button type="button" className="btn-ghost min-h-11 text-xs" onClick={() => setArm(null)}>No</button>
                  </span>
                ) : (
                  <button type="button" className="btn-ghost min-h-11 text-xs text-danger" onClick={() => setArm(m.id)}>Quitar<span className="sr-only"> a {m.full_name ?? m.email}</span></button>
                )}
              </>
            ) : (
              <span className="rounded-full bg-foreground/[0.07] px-2 py-0.5 text-[11px] font-semibold text-foreground/80">{m.role === "owner" ? "Responsable" : "Miembro"}</span>
            )}
          </li>
        ))}
      </ul>
      <ResultMsg msg={msg} className="mt-2" />
    </>
  );
}

/** El responsable invita directamente; el resto pide acceso al responsable (#148, #244). */
export function AddTeammate({ orgId, canInvite }: { orgId: string; canInvite: boolean }) {
  const { readOnly, flash } = usePanel();
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"member" | "owner">("member");
  const [canReviewVideos, setCanReviewVideos] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  if (readOnly) return <p className="text-xs text-muted">{READ_ONLY_HINT}.</p>;
  return (
    <form
      className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = canInvite ? await inviteTeammate({ org_id: orgId, name, email, role, can_review_videos: role === "member" && canReviewVideos }) : await requestTeammate({ org_id: orgId, name, email });
          if (r.ok) {
            setMsg(null);
            flash({ ok: true, text: r.info ?? "Hecho." });
            setName("");
            setEmail("");
            setCanReviewVideos(false);
            // inviteTeammate ya revalida (re-render en la misma respuesta); requestTeammate no, así que ahí se refresca.
            if (!canInvite) router.refresh();
          } else setMsg({ ok: false, text: r.error ?? "Error" });
        });
      }}
    >
      <label className="sr-only" htmlFor="tm-name">Nombre de la persona</label>
      <input id="tm-name" className="input" placeholder="Nombre" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} required />
      <label className="sr-only" htmlFor="tm-email">Email de la persona</label>
      <input id="tm-email" className="input" type="email" placeholder="email@ejemplo.com" value={email} maxLength={200} onChange={(e) => setEmail(e.target.value)} required />
      <button className="btn-secondary min-h-11 text-xs" disabled={pending} aria-busy={pending}>{pending ? "Enviando…" : canInvite ? "Invitar" : "Pedir acceso"}</button>
      {canInvite && (
        <div className="sm:col-span-3">
          <label className="sr-only" htmlFor="tm-role">Rol</label>
          <select id="tm-role" className="input min-h-11 max-w-xs text-xs" value={role} onChange={(e) => setRole(e.target.value as "member" | "owner")}>
            <option value="member">Miembro: campañas y propuestas</option>
            <option value="owner">Responsable: además vídeos, equipo, datos y dinero</option>
          </select>
          {role === "member" && (
            <label className="mt-2 flex min-h-11 items-center gap-2 text-xs text-foreground/80">
              <input type="checkbox" className="accent-[var(--brand)]" checked={canReviewVideos} onChange={(e) => setCanReviewVideos(e.target.checked)} />
              Puede aprobar vídeos (aprobar un vídeo paga al creador con el presupuesto)
            </label>
          )}
        </div>
      )}
      <ResultMsg msg={msg} className="sm:col-span-3" />
    </form>
  );
}
