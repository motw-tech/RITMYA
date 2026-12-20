"use client";
import { useActionState, useId, useState, useTransition } from "react";
import { FormMsg } from "@/components/app/FormMsg";
import { ConfirmButton } from "@/components/app/ConfirmButton";
import type { ActionState } from "@/lib/action-state";
import { EMPTY_STATE } from "@/lib/action-state";
import { renderOutreach, type OutreachConfig } from "@/lib/outreach-defaults";
import { addSearch, addSeeds, addSuppressions, deleteSearch, deleteSeed, expandSeedNow, runOutreachNow, runSearchNow, saveOutreachConfig, sendToLead, setLeadStatus, toggleSearch, toggleSeed, type SaveResult } from "./actions";

type Draft = Omit<OutreachConfig, "daily_limit" | "follow_up_days" | "min_followers" | "max_followers" | "regions" | "following_per_seed"> & { daily_limit: string; follow_up_days: string; min_followers: string; max_followers: string; regions: string; following_per_seed: string };

const toDraft = (c: OutreachConfig): Draft => ({ ...c, daily_limit: String(c.daily_limit), follow_up_days: String(c.follow_up_days), min_followers: String(c.min_followers), max_followers: String(c.max_followers), regions: c.regions.join(", "), following_per_seed: String(c.following_per_seed) });
const fromDraft = (d: Draft) => ({
  ...d,
  daily_limit: Number(d.daily_limit),
  follow_up_days: Number(d.follow_up_days),
  min_followers: Number(d.min_followers),
  max_followers: Number(d.max_followers),
  following_per_seed: Number(d.following_per_seed),
  regions: d.regions.split(/[\s,;]+/).map((r) => r.trim().toUpperCase()).filter(Boolean),
});

function Field({ label, help, children, error }: { label: string; help?: string; children: (id: string) => React.ReactNode; error?: string }) {
  const id = useId();
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      {children(id)}
      {error && <p className="mt-1 text-xs text-danger">{error}</p>}
      {help && <p className="help">{help}</p>}
    </div>
  );
}

const SAMPLE = { nombre: "Laura", handle: "laura.canta", seguidores: "24 k", enlace: "https://www.ritmya.com/registro?utm_source=captacion", baja: "https://www.ritmya.com/api/captacion/baja?t=…" };

export function OutreachConfigForm({ initial, version, canEdit }: { initial: OutreachConfig; version: string | null; canEdit: boolean }) {
  const [v, setV] = useState<Draft>(toDraft(initial));
  const [ver, setVer] = useState(version);
  const [state, setState] = useState<SaveResult>({});
  const [pending, start] = useTransition();
  const [preview, setPreview] = useState<1 | 2>(1);
  const set = (p: Partial<Draft>) => setV((x) => ({ ...x, ...p }));
  const err = (k: string) => state.fieldErrors?.[k];
  const save = () =>
    start(async () => {
      const r = await saveOutreachConfig(fromDraft(v), ver);
      if (r.ok && r.version !== undefined) setVer(r.version);
      setState(r);
    });
  const subj = renderOutreach(preview === 1 ? v.subject_1 : v.subject_2, SAMPLE);
  const body = renderOutreach(preview === 1 ? v.body_1 : v.body_2, SAMPLE);
  return (
    <fieldset disabled={!canEdit || pending} className="space-y-5">
      <label className="flex items-start gap-3 rounded-[var(--radius-card)] border border-border bg-background p-4">
        <input type="checkbox" className="mt-1" checked={v.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
        <span>
          <span className="block font-semibold">{v.enabled ? "Agente encendido: escribe solo cada mañana" : "Agente apagado: busca creadores, pero no escribe a nadie"}</span>
          <span className="block text-xs text-muted">Con el agente apagado puedes seguir lanzando búsquedas y escribir a contactos sueltos desde la lista. Enciéndelo cuando el remitente esté verificado y las plantillas te convenzan.</span>
        </span>
      </label>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Correos al día" help="Primeros correos + recordatorios. Empieza en 20–40 y sube poco a poco: un dominio nuevo que manda 200 el primer día acaba en spam." error={err("daily_limit")}>{(id) => <input id={id} type="number" className="input" value={v.daily_limit} onChange={(e) => set({ daily_limit: e.target.value })} />}</Field>
        <Field label="Recordatorio a los (días)" help="Si no se registra ni se da de baja. 0 = sin recordatorio." error={err("follow_up_days")}>{(id) => <input id={id} type="number" className="input" value={v.follow_up_days} onChange={(e) => set({ follow_up_days: e.target.value })} />}</Field>
        <Field label="Seguidores mínimos" help="Por debajo no se guarda el contacto." error={err("min_followers")}>{(id) => <input id={id} type="number" className="input" value={v.min_followers} onChange={(e) => set({ min_followers: e.target.value })} />}</Field>
        <Field label="Seguidores máximos" help="Por encima tampoco (ya tienen agencia)." error={err("max_followers")}>{(id) => <input id={id} type="number" className="input" value={v.max_followers} onChange={(e) => set({ max_followers: e.target.value })} />}</Field>
        <Field label="Regiones (ISO2, separadas por comas)" help="Solo se aplica cuando TikTok devuelve la región del autor. Vacío = todas." error={err("regions")}>{(id) => <input id={id} className="input" value={v.regions} onChange={(e) => set({ regions: e.target.value })} placeholder="ES, MX, AR" />}</Field>
        <Field label="Responder a" help="Dónde llegan las respuestas. Vacío = al remitente." error={err("reply_to")}>{(id) => <input id={id} type="email" className="input" value={v.reply_to} onChange={(e) => set({ reply_to: e.target.value })} placeholder="martin@ritmya.com" />}</Field>
        <Field label="Texto del botón" error={err("cta_label")}>{(id) => <input id={id} className="input" value={v.cta_label} onChange={(e) => set({ cta_label: e.target.value })} />}</Field>
      </div>
      <div className="rounded-[var(--radius-card)] border border-border bg-background p-4">
        <p className="mb-2 text-sm font-semibold">Qué se explora de cada creador semilla</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.expand_following} onChange={(e) => set({ expand_following: e.target.checked })} /> A quién sigue (si su lista es pública)</label>
          <Field label="Seguidos por semilla (máx.)" error={err("following_per_seed")}>{(id) => <input id={id} type="number" className="input" value={v.following_per_seed} onChange={(e) => set({ following_per_seed: e.target.value })} />}</Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.expand_related} onChange={(e) => set({ expand_related: e.target.checked })} /> Creadores de los vídeos relacionados con los suyos</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.expand_hashtags} onChange={(e) => set({ expand_hashtags: e.target.checked })} /> Sus hashtags más usados pasan a ser búsquedas</label>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={v.auto_seed_signups} onChange={(e) => set({ auto_seed_signups: e.target.checked })} /> Bola de nieve: cada contacto que se registra pasa a ser semilla</label>
        </div>
        <p className="help">Las menciones en sus vídeos se exploran siempre. Cada semilla se vuelve a explorar cada 14 días.</p>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-4">
          <p className="text-xs text-muted">Marcadores: <code>{"{nombre}"}</code> (primer nombre o usuario), <code>{"{handle}"}</code>, <code>{"{seguidores}"}</code>, <code>{"{enlace}"}</code> (registro), <code>{"{baja}"}</code>. El botón de registro y el enlace de baja van siempre al final aunque no los pongas.</p>
          <Field label="Primer correo · asunto" error={err("subject_1")}>{(id) => <input id={id} className="input" value={v.subject_1} onChange={(e) => set({ subject_1: e.target.value })} onFocus={() => setPreview(1)} />}</Field>
          <Field label="Primer correo · texto" help="Párrafos separados por una línea en blanco." error={err("body_1")}>{(id) => <textarea id={id} className="input min-h-44" value={v.body_1} onChange={(e) => set({ body_1: e.target.value })} onFocus={() => setPreview(1)} />}</Field>
          <Field label="Recordatorio · asunto" error={err("subject_2")}>{(id) => <input id={id} className="input" value={v.subject_2} onChange={(e) => set({ subject_2: e.target.value })} onFocus={() => setPreview(2)} />}</Field>
          <Field label="Recordatorio · texto" error={err("body_2")}>{(id) => <textarea id={id} className="input min-h-32" value={v.body_2} onChange={(e) => set({ body_2: e.target.value })} onFocus={() => setPreview(2)} />}</Field>
        </div>
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs">
            <span className="text-muted">Vista previa</span>
            <button type="button" className={`badge ${preview === 1 ? "bg-brand-soft text-brand" : ""}`} onClick={() => setPreview(1)}>Primer correo</button>
            <button type="button" className={`badge ${preview === 2 ? "bg-brand-soft text-brand" : ""}`} onClick={() => setPreview(2)}>Recordatorio</button>
          </div>
          <div className="rounded-[var(--radius-card)] border border-border bg-[#fbf8f3] p-5 text-sm text-[#2b3347]">
            <p className="mb-3 text-xs text-muted">Asunto: <strong className="text-foreground">{subj || "—"}</strong></p>
            <div className="rounded-xl border border-[#e6e1d8] bg-white p-5">
              <p className="mb-3 text-lg font-extrabold text-[#14213d]">{subj.replace(/^re:\s*/i, "") || "—"}</p>
              {body.split(/\n{2,}/).map((p, i) => <p key={i} className="mb-3 whitespace-pre-line leading-relaxed">{p}</p>)}
              <span className="inline-block rounded-full bg-[#ff5a36] px-5 py-2 font-bold text-white">{v.cta_label || "Registrarme"}</span>
            </div>
            <p className="mt-3 text-[11px] text-muted">Te escribimos porque publicas este email como contacto profesional en tu perfil. Si no quieres recibir más correos de Ritmya, date de baja aquí (un clic, sin preguntas).</p>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" onClick={save} disabled={pending}>{pending ? "Guardando…" : "Guardar"}</button>
        <FormMsg state={state} okText="Guardado." />
      </div>
    </fieldset>
  );
}

export function SearchForm({ canManage }: { canManage: boolean }) {
  const [state, action, pending] = useActionState(addSearch, EMPTY_STATE);
  return (
    // A11Y-02: etiquetas visibles enlazadas a cada campo (el marcador desaparecía al escribir).
    <form action={action} className="grid gap-2 sm:grid-cols-[130px_1fr_110px_auto] sm:items-end">
      <label className="grid gap-1 text-xs font-semibold">Tipo
      <select name="kind" className="input" defaultValue="hashtag" disabled={!canManage}>
        <option value="hashtag">Hashtag</option>
        <option value="keyword">Búsqueda</option>
      </select>
      </label>
      <label className="grid gap-1 text-xs font-semibold">Hashtag o búsqueda (sin #)
      <input name="query" className="input" placeholder="cantante, cover, musicaespañola, reggaeton…" required disabled={!canManage} />
      </label>
      <label className="grid gap-1 text-xs font-semibold">Vídeos por pasada
      <input name="results_per_run" type="number" className="input" defaultValue={100} min={10} max={500} disabled={!canManage} />
      </label>
      <button className="btn-secondary" disabled={!canManage || pending}>{pending ? "…" : "+ Añadir"}</button>
      <div className="sm:col-span-4"><FormMsg state={state} okText="Búsqueda añadida: se lanza en la próxima pasada o ahora con «Buscar ya»." /></div>
    </form>
  );
}

export function SeedForm({ canManage }: { canManage: boolean }) {
  const [state, action, pending] = useActionState(addSeeds, EMPTY_STATE);
  return (
    <form action={action} className="space-y-2">
      <label className="grid gap-1 text-xs font-semibold">Usuarios de TikTok (uno por línea: @usuario o el enlace del perfil)
      <textarea name="handles" className="input min-h-20" placeholder="@laura.canta&#10;https://www.tiktok.com/@otro.creador" required disabled={!canManage} />
      </label>
      <div className="flex items-center gap-3">
        <button className="btn-secondary text-xs" disabled={!canManage || pending}>{pending ? "…" : "+ Añadir semillas"}</button>
        <FormMsg state={state} okText="Añadidas." />
      </div>
    </form>
  );
}

export function SeedRowActions({ id, active, canManage }: { id: string; active: boolean; canManage: boolean }) {
  const [state, setState] = useState<ActionState>({});
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionState>) => start(async () => setState(await fn()));
  return (
    <div className="flex flex-wrap items-center justify-end gap-1">
      <button type="button" className="btn-secondary text-xs" disabled={!canManage || pending} onClick={() => run(() => expandSeedNow(id))}>{pending ? "Explorando… (2–4 min)" : "Explorar ya"}</button>
      <button type="button" className="btn-ghost text-xs" disabled={!canManage || pending} onClick={() => run(() => toggleSeed(id, !active))}>{active ? "Pausar" : "Activar"}</button>
      <ConfirmButton label="Borrar" effect="Se borra la semilla; los contactos ya encontrados se quedan." confirmLabel="Sí, borrar" danger popover className="btn-ghost text-xs" disabled={!canManage || pending} onConfirm={() => run(() => deleteSeed(id))} />
      {(state.error || state.info) && <p className={`basis-full text-right text-xs ${state.error ? "text-danger" : "text-muted"}`}>{state.error ?? state.info}</p>}
    </div>
  );
}

export function SearchRowActions({ id, active, canManage }: { id: string; active: boolean; canManage: boolean }) {
  const [state, setState] = useState<ActionState>({});
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionState>) => start(async () => setState(await fn()));
  return (
    <div className="flex flex-wrap items-center justify-end gap-1">
      <button type="button" className="btn-secondary text-xs" disabled={!canManage || pending} onClick={() => run(() => runSearchNow(id))}>{pending ? "Buscando…" : "Buscar ya"}</button>
      <button type="button" className="btn-ghost text-xs" disabled={!canManage || pending} onClick={() => run(() => toggleSearch(id, !active))}>{active ? "Pausar" : "Activar"}</button>
      <ConfirmButton label="Borrar" effect="Se borra la búsqueda; los creadores ya encontrados se quedan." confirmLabel="Sí, borrar" danger popover className="btn-ghost text-xs" disabled={!canManage || pending} onConfirm={() => run(() => deleteSearch(id))} />
      {(state.error || state.info) && <p className={`basis-full text-right text-xs ${state.error ? "text-danger" : "text-muted"}`}>{state.error ?? state.info}</p>}
    </div>
  );
}

export function RunButtons({ canManage, enabled }: { canManage: boolean; enabled: boolean }) {
  const [state, setState] = useState<ActionState>({});
  const [pending, start] = useTransition();
  const run = (what: "discover" | "send" | "signups" | "seeds") => start(async () => setState(await runOutreachNow(what)));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="btn-secondary text-xs" disabled={!canManage || pending} onClick={() => run("seeds")}>Explorar una semilla pendiente</button>
      <button type="button" className="btn-secondary text-xs" disabled={!canManage || pending} onClick={() => run("discover")}>Lanzar las búsquedas</button>
      <ConfirmButton label="Enviar los correos de hoy" effect={enabled ? "Se escribe a los contactos nuevos (y recordatorios vencidos) hasta el límite diario." : "El agente está apagado: no se enviará nada. Enciéndelo y guarda."} confirmLabel="Enviar" popover className="btn-primary text-xs" disabled={!canManage || pending || !enabled} onConfirm={() => run("send")} />
      <button type="button" className="btn-ghost text-xs" disabled={!canManage || pending} onClick={() => run("signups")}>Cruzar con registros</button>
      {pending && <span className="text-xs text-muted">Trabajando… (una búsqueda tarda 1–3 min)</span>}
      {(state.error || state.info) && <p className={`basis-full text-xs ${state.error ? "text-danger" : "text-muted"}`}>{state.error ?? state.info}</p>}
    </div>
  );
}

export function LeadActions({ id, status, email, canManage }: { id: string; status: string; email: string | null; canManage: boolean }) {
  const [state, setState] = useState<ActionState>({});
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionState>) => start(async () => setState(await fn()));
  const canSend = !!email && (status === "new" || status === "sent");
  return (
    <div className="flex flex-wrap items-center justify-end gap-1">
      {canSend && <ConfirmButton label={status === "sent" ? "Recordatorio" : "Escribir"} effect={`Se envía ${status === "sent" ? "el recordatorio" : "el primer correo"} a ${email} ahora (cuenta para el límite del día).`} confirmLabel="Enviar" popover className="btn-secondary text-xs" disabled={!canManage || pending} onConfirm={() => run(() => sendToLead(id))} />}
      {["sent", "followed_up"].includes(status) && <button type="button" className="btn-ghost text-xs" disabled={!canManage || pending} onClick={() => run(() => setLeadStatus(id, "replied"))}>Respondió</button>}
      {["new", "sent", "followed_up", "replied", "no_email"].includes(status) && <button type="button" className="btn-ghost text-xs" disabled={!canManage || pending} onClick={() => run(() => setLeadStatus(id, "excluded"))}>Excluir</button>}
      {["excluded", "bounced"].includes(status) && email && <button type="button" className="btn-ghost text-xs" disabled={!canManage || pending} onClick={() => run(() => setLeadStatus(id, "new"))}>A la cola</button>}
      {(state.error || state.info) && <p className={`basis-full text-right text-xs ${state.error ? "text-danger" : "text-muted"}`}>{state.error ?? state.info}</p>}
    </div>
  );
}

export function SuppressionForm({ canManage }: { canManage: boolean }) {
  const [state, action, pending] = useActionState(addSuppressions, EMPTY_STATE);
  return (
    <form action={action} className="space-y-2">
      <label className="grid gap-1 text-xs font-semibold">Emails que no se contactan (uno por línea o separados por comas)
      <textarea name="emails" className="input min-h-20" placeholder="nombre@ejemplo.com" disabled={!canManage} />
      </label>
      <div className="flex items-center gap-3">
        <button className="btn-secondary text-xs" disabled={!canManage || pending}>{pending ? "…" : "Añadir a la lista"}</button>
        <FormMsg state={state} okText="Añadidos." />
      </div>
    </form>
  );
}
