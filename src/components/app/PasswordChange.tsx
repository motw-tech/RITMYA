"use client";
import { useState, useTransition } from "react";
import { PASSWORD_RULES } from "@/lib/password";
import { changePasswordSecure } from "@/lib/password-actions";

/** Cambio de contraseña con la actual (si existe), dos nuevas iguales y reglas visibles. */
export function PasswordChange({ hasPassword }: { hasPassword: boolean }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const allOk = PASSWORD_RULES.every((r) => r.test(next)) && next === confirm && (!hasPassword || current.length > 0);
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await changePasswordSecure({ current, next, confirm });
          setMsg(r.ok ? { ok: true, text: hasPassword ? "Contraseña cambiada." : "Contraseña creada. A partir de ahora también puedes entrar con ella." } : { ok: false, text: r.error ?? "Error" });
          if (r.ok) {
            setCurrent("");
            setNext("");
            setConfirm("");
          }
        });
      }}
    >
      {hasPassword ? (
        <div>
          <label className="label" htmlFor="pw-current">Contraseña actual</label>
          <input id="pw-current" type="password" className="input" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
        </div>
      ) : (
        <p className="text-xs text-white/55">Tu cuenta entra con enlace de acceso o con Google. Crea una contraseña para poder entrar también con email y contraseña.</p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="pw-next">{hasPassword ? "Nueva contraseña" : "Contraseña"}</label>
          <input id="pw-next" type="password" className="input" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" required />
        </div>
        <div>
          <label className="label" htmlFor="pw-confirm">Repítela</label>
          <input id="pw-confirm" type="password" className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
          {confirm && next !== confirm && <p className="mt-1 text-xs text-danger">No coinciden.</p>}
        </div>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
        {PASSWORD_RULES.map((r) => (
          <li key={r.key} className={r.test(next) ? "text-ok" : "text-white/45"}>{r.test(next) ? "✓" : "○"} {r.label}</li>
        ))}
      </ul>
      <div className="flex items-center gap-3">
        <button className="btn-primary text-sm" disabled={pending || !allOk}>{pending ? "Guardando…" : hasPassword ? "Cambiar contraseña" : "Crear contraseña"}</button>
        {msg && <p className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
      </div>
    </form>
  );
}
