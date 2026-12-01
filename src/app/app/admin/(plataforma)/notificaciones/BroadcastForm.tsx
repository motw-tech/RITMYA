"use client";
import { useId, useState, useTransition } from "react";
import { ConfirmButton } from "@/components/app/ConfirmButton";
import { FormMsg } from "@/components/app/FormMsg";
import type { ActionState } from "@/lib/action-state";
import { sendAdminBroadcast } from "./actions";

type Audience = "creators_approved" | "creators_all" | "artists" | "everyone" | "one";
type Counts = Record<Exclude<Audience, "one">, { users: number; devices: number }>;

const OPTIONS: { value: Audience; label: string }[] = [
  { value: "creators_approved", label: "Creadores aprobados" },
  { value: "creators_all", label: "Todos los creadores (también los que están en revisión)" },
  { value: "artists", label: "Artistas (todos los equipos de las organizaciones)" },
  { value: "everyone", label: "Todos (creadores y artistas)" },
  { value: "one", label: "Una persona (por su email)" },
];

const LINKS: { label: string; href: string }[] = [
  { label: "Campañas del creador", href: "/app/creador/campanas" },
  { label: "Mis vídeos (creador)", href: "/app/creador/videos" },
  { label: "Mi cartera (creador)", href: "/app/creador/dinero" },
  { label: "Eventos del creador", href: "/app/creador/eventos" },
  { label: "Campañas del artista", href: "/app/artista/campanas" },
];

function Field({ label, help, error, children }: { label: string; help?: string; error?: string; children: (id: string) => React.ReactNode }) {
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

export function BroadcastForm({ counts, canSend }: { counts: Counts | null; canSend: boolean }) {
  const [audience, setAudience] = useState<Audience>("creators_approved");
  const [email, setEmail] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [href, setHref] = useState("");
  const [saveNotice, setSaveNotice] = useState(true);
  const [state, setState] = useState<ActionState>({});
  const [pending, start] = useTransition();
  const err = (k: string) => state.fieldErrors?.[k];

  const c = audience === "one" ? null : counts?.[audience];
  const who = audience === "one" ? (email.trim() || "la persona elegida") : `${c ? `${c.users} persona(s)` : "el público elegido"}`;
  const effect = `Se manda «${title.trim() || "(sin título)"}» a ${who}${c ? `, con ${c.devices} iPhone(s) con la app` : ""}${saveNotice ? " y se guarda en sus Avisos" : ""}. No se puede deshacer.`;

  const send = () =>
    start(async () => {
      const r = await sendAdminBroadcast({ audience, email, title, body, href, save_notice: saveNotice });
      setState(r);
      if (r.ok) {
        setTitle("");
        setBody("");
      }
    });

  return (
    <fieldset disabled={!canSend || pending} className="space-y-5">
      <Field label="A quién" error={err("audience")}>
        {(id) => (
          <select id={id} className="input" value={audience} onChange={(e) => setAudience(e.target.value as Audience)}>
            {OPTIONS.map((o) => {
              const n = o.value === "one" ? null : counts?.[o.value];
              return (
                <option key={o.value} value={o.value}>
                  {o.label}
                  {n ? ` · ${n.users} personas, ${n.devices} iPhones` : ""}
                </option>
              );
            })}
          </select>
        )}
      </Field>

      {audience === "one" && (
        <Field label="Email de la cuenta" error={err("email")}>
          {(id) => <input id={id} type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="persona@ejemplo.com" autoComplete="off" />}
        </Field>
      )}

      <Field label="Título" help={`${title.length}/120. Es la línea en negrita de la notificación.`} error={err("title")}>
        {(id) => <input id={id} className="input" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="¡Nuevas campañas esta semana!" />}
      </Field>

      <Field label="Texto (opcional)" help={`${body.length}/400. En la pantalla bloqueada se ven unas dos líneas.`} error={err("body")}>
        {(id) => <textarea id={id} className="input min-h-24" maxLength={400} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Entra y apúntate antes de que se llenen." />}
      </Field>

      <Field label="Qué se abre al tocarla (opcional)" help="Una ruta del panel. Vacío: Avisos de cada uno. Ojo: una ruta del creador no la puede abrir un artista." error={err("href")}>
        {(id) => (
          <>
            <input id={id} className="input" value={href} onChange={(e) => setHref(e.target.value)} placeholder="/app/creador/campanas" />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {LINKS.map((l) => (
                <button key={l.href} type="button" className="rounded-full border border-border px-2.5 py-1 text-xs hover:bg-foreground/[0.05]" onClick={() => setHref(l.href)}>
                  {l.label}
                </button>
              ))}
            </div>
          </>
        )}
      </Field>

      <label className="flex items-start gap-3 rounded-[var(--radius-card)] border border-border bg-background p-4">
        <input type="checkbox" className="mt-1" checked={saveNotice} onChange={(e) => setSaveNotice(e.target.checked)} />
        <span>
          <span className="block font-semibold">Guardar también en Avisos</span>
          <span className="block text-xs text-muted">La ven en su panel aunque no tengan la app o no hayan dado permiso para notificaciones. A cada organización le llega un aviso de equipo.</span>
        </span>
      </label>

      <FormMsg state={state} okText="Enviada." />

      <ConfirmButton label={pending ? "Enviando…" : "Enviar notificación"} confirmLabel="Sí, enviar" effect={effect} onConfirm={send} className="btn-primary" disabled={!canSend || pending || title.trim().length < 3} pending={pending} />
    </fieldset>
  );
}
