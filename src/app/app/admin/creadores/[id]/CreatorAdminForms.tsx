"use client";
import { useActionState } from "react";
import type { AccountStatus as AccStatus, CreatorAccount, ReviewStatus } from "@/lib/database.types";
import { AUDIENCE_COUNTRIES } from "@/lib/pricing";
import { deleteAccountAdmin, markVerified, refreshMetrics, setAccountStatus, setReviewStatus, updateAccountAdmin, updateCreatorProfile, type AdminState } from "../actions";

function Msg({ state }: { state: AdminState }) {
  if (state.error) return <p className="text-sm text-danger">{state.error}</p>;
  if (state.ok) return <p className="text-sm text-ok">Hecho.{state.info ? ` ${state.info}` : ""}</p>;
  return null;
}

const COUNTRIES = [["ES", "España"], ["MX", "México"], ["AR", "Argentina"], ["CO", "Colombia"], ["CL", "Chile"], ["PE", "Perú"], ["US", "Estados Unidos"], ["PT", "Portugal"], ["IT", "Italia"], ["FR", "Francia"], ["OT", "Otro"]] as const;
const LANGS = [["es", "Español"], ["ca", "Catalán"], ["en", "Inglés"], ["pt", "Portugués"]] as const;
const NICHES = ["lipsync", "trends", "baile", "humor", "pareja", "lifestyle", "deporte", "moda", "gaming", "viajes", "comida", "otros"];

function Review({ creatorId, status, note }: { creatorId: string; status: ReviewStatus; note: string }) {
  const [state, action, pending] = useActionState(setReviewStatus, {} as AdminState);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="id" value={creatorId} />
      <div>
        <label className="label" htmlFor="note">Nota para el creador</label>
        <textarea id="note" name="note" className="input min-h-20" defaultValue={note} placeholder="Si pides cambios, explícale qué debe corregir; lo recibirá por email." />
      </div>
      <div className="flex flex-wrap gap-2">
        <button name="status" value="approved" className="btn-primary" disabled={pending || status === "approved"}>Aprobar</button>
        <button name="status" value="rejected" className="btn-secondary" disabled={pending}>Pedir cambios / rechazar</button>
        <button name="status" value="pending" className="btn-ghost" disabled={pending}>Volver a pendiente</button>
        <button name="status" value="suspended" className="btn-ghost text-danger" disabled={pending}>Suspender perfil</button>
      </div>
      <Msg state={state} />
    </form>
  );
}

interface ProfileInput {
  display_name: string;
  email: string;
  country: string;
  content_language: string;
  audience_country: string;
  niches: string[];
  suggested_eur: number | null;
  price_eur: number | null;
  internal_rating: number | null;
  internal_note: string;
}

function Profile({ creatorId, v }: { creatorId: string; v: ProfileInput }) {
  const [state, action, pending] = useActionState(updateCreatorProfile, {} as AdminState);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="id" value={creatorId} />
      <div>
        <label className="label" htmlFor="display_name">Nombre</label>
        <input id="display_name" name="display_name" className="input" defaultValue={v.display_name} required />
      </div>
      <div>
        <label className="label" htmlFor="email">Email</label>
        <input id="email" name="email" type="email" className="input" defaultValue={v.email} required />
      </div>
      <div>
        <label className="label" htmlFor="country">País del creador</label>
        <select id="country" name="country" className="input" defaultValue={v.country}>
          {COUNTRIES.map(([c, l]) => (<option key={c} value={c}>{l}</option>))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="content_language">Idioma del contenido</label>
        <select id="content_language" name="content_language" className="input" defaultValue={v.content_language}>
          {LANGS.map(([c, l]) => (<option key={c} value={c}>{l}</option>))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="audience_country">Audiencia principal</label>
        <select id="audience_country" name="audience_country" className="input" defaultValue={v.audience_country}>
          {AUDIENCE_COUNTRIES.map(([c, l]) => (<option key={c} value={c}>{l}</option>))}
        </select>
        <p className="help">Cambia el factor del precio sugerido.</p>
      </div>
      <div>
        <label className="label" htmlFor="niches">Tipo de contenido (separado por comas)</label>
        <input id="niches" name="niches" className="input" defaultValue={v.niches.join(", ")} placeholder={NICHES.join(", ")} />
      </div>
      <div>
        <label className="label" htmlFor="suggested_eur">Precio sugerido (€)</label>
        <input id="suggested_eur" name="suggested_eur" type="number" className="input" defaultValue={v.suggested_eur ?? ""} min={0} />
        <p className="help">Vacío = se calcula solo con views × CPM × audiencia.</p>
      </div>
      <div>
        <label className="label" htmlFor="price_eur">Precio fijado (€)</label>
        <input id="price_eur" name="price_eur" type="number" className="input" defaultValue={v.price_eur ?? ""} min={0} />
      </div>
      <div>
        <label className="label" htmlFor="internal_rating">Valoración interna (1–5)</label>
        <select id="internal_rating" name="internal_rating" className="input" defaultValue={v.internal_rating ?? ""}>
          <option value="">—</option>
          {[1, 2, 3, 4, 5].map((n) => (<option key={n} value={n}>{n}</option>))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="internal_note">Nota interna (no la ve el creador)</label>
        <input id="internal_note" name="internal_note" className="input" defaultValue={v.internal_note} />
      </div>
      <div className="flex items-center gap-3 sm:col-span-2">
        <button className="btn-primary" disabled={pending}>{pending ? "Guardando…" : "Guardar ficha"}</button>
        <Msg state={state} />
      </div>
    </form>
  );
}

function AccountRow({ creatorId, account, scrapingEnabled }: { creatorId: string; account: CreatorAccount; scrapingEnabled: boolean }) {
  const [uState, uAction, uPending] = useActionState(updateAccountAdmin, {} as AdminState);
  const [rState, rAction, rPending] = useActionState(refreshMetrics, {} as AdminState);
  const [dState, dAction, dPending] = useActionState(deleteAccountAdmin, {} as AdminState);
  return (
    <div className="space-y-2 py-3">
      <form action={uAction} className="grid items-end gap-2 sm:grid-cols-[110px_1fr_1fr_1fr_auto]">
        <input type="hidden" name="id" value={creatorId} />
        <input type="hidden" name="account_id" value={account.id} />
        <div>
          <span className="label">Red</span>
          <p className="py-2 text-sm font-medium capitalize">{account.platform}</p>
        </div>
        <div>
          <label className="label">Usuario</label>
          <input name="handle" className="input" defaultValue={account.handle} />
        </div>
        <div>
          <label className="label">Seguidores</label>
          <input name="followers" type="number" className="input" defaultValue={account.followers ?? ""} min={0} />
        </div>
        <div>
          <label className="label">Views medias (30 días)</label>
          <input name="median_views" type="number" className="input" defaultValue={account.median_views_30d ?? ""} min={0} />
        </div>
        <div className="flex flex-col gap-1">
          <label className="flex items-center gap-1.5 text-xs">
            <input type="checkbox" name="verified" value="1" defaultChecked={account.verified} /> Verificado
          </label>
          <button className="btn-secondary text-xs" disabled={uPending}>{uPending ? "Guardando…" : "Guardar"}</button>
        </div>
      </form>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        {account.url && <a className="text-brand hover:underline" href={account.url} target="_blank" rel="noreferrer">Abrir perfil</a>}
        {account.measured_at && <span>· medido {new Date(account.measured_at).toLocaleString("es-ES")}</span>}
        {account.videos_30d != null && <span>· {account.videos_30d} vídeos en 30 días</span>}
        {scrapingEnabled && (
          <form action={rAction} className="inline">
            <input type="hidden" name="id" value={creatorId} />
            <input type="hidden" name="account_id" value={account.id} />
            <button className="btn-ghost px-2 text-xs" disabled={rPending}>{rPending ? "Leyendo…" : "· Releer con Apify"}</button>
          </form>
        )}
        <form action={dAction} className="inline">
          <input type="hidden" name="id" value={creatorId} />
          <input type="hidden" name="account_id" value={account.id} />
          <button className="btn-ghost px-2 text-xs text-danger" disabled={dPending}>· Quitar cuenta</button>
        </form>
      </div>
      <Msg state={uState.error || uState.ok ? uState : rState.error || rState.ok ? rState : dState} />
    </div>
  );
}

function AccountStatus({ creatorId, status }: { creatorId: string; status: AccStatus }) {
  const [state, action, pending] = useActionState(setAccountStatus, {} as AdminState);
  return (
    <form action={action} className="mt-3 space-y-2">
      <input type="hidden" name="id" value={creatorId} />
      {status === "active" ? (
        <>
          <input name="reason" className="input" placeholder="Motivo (lo verá el usuario)" />
          <button name="status" value="suspended" className="btn-secondary text-danger" disabled={pending}>Suspender cuenta</button>
        </>
      ) : (
        <button name="status" value="active" className="btn-secondary" disabled={pending}>Reactivar cuenta</button>
      )}
      <Msg state={state} />
    </form>
  );
}

// Compatibilidad con el nombre anterior
const AccountActions = AccountRow;
const Edit = Profile;

export const CreatorAdminForms = { Review, Profile, Edit, AccountRow, AccountActions, AccountStatus };
export { markVerified };
