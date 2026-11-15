"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { PASSWORD_RULES, passwordOk, passwordTooLong } from "@/lib/password";
import { changePasswordSecure } from "@/lib/password-actions";

/** Cambio de contraseña con la actual (si existe), dos nuevas iguales y reglas visibles. */
export function PasswordChange({ hasPassword }: { hasPassword: boolean }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const allOk = passwordOk(next) && next === confirm && (!hasPassword || current.length > 0);
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await changePasswordSecure({ current, next, confirm });
          setMsg(r.ok ? { ok: true, text: hasPassword ? "Contraseña cambiada. Hemos cerrado la sesión en tus otros dispositivos." : "Contraseña creada. A partir de ahora también puedes entrar con ella." } : { ok: false, text: r.error ?? "Error" });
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
          <input id="pw-current" type="password" className="input" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required maxLength={200} />
          <p className="mt-1 text-xs text-muted">
            ¿No la recuerdas?{" "}
            <Link href="/recuperar" className="underline hover:text-foreground">
              Te enviamos un enlace para crear otra
            </Link>
            .
          </p>
        </div>
      ) : (
        <p className="text-xs text-muted">Tu cuenta entra con enlace de acceso o con una red social. Crea una contraseña para poder entrar también con email y contraseña (por seguridad, tienes que haber entrado hace menos de 15 minutos).</p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="pw-next">{hasPassword ? "Nueva contraseña" : "Contraseña"}</label>
          <input id="pw-next" type="password" className="input" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" required maxLength={200} aria-describedby="pw-rules" aria-invalid={(next.length > 0 && !passwordOk(next)) || undefined} />
        </div>
        <div>
          <label className="label" htmlFor="pw-confirm">Repítela</label>
          <input id="pw-confirm" type="password" className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required maxLength={200} aria-invalid={(confirm.length > 0 && next !== confirm) || undefined} aria-describedby={confirm && next !== confirm ? "pw-mismatch" : undefined} />
          {confirm && next !== confirm && (
            <p id="pw-mismatch" className="mt-1 text-xs text-danger">
              No coinciden.
            </p>
          )}
        </div>
      </div>
      <ul id="pw-rules" className="flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
        {PASSWORD_RULES.map((r) => {
          const ok = r.test(next);
          return (
            <li key={r.key} className={ok ? "text-ok" : "text-muted"}>
              <span aria-hidden>{ok ? "✓" : "○"}</span> {r.label}
              <span className="sr-only">{ok ? " (cumplido)" : " (pendiente)"}</span>
            </li>
          );
        })}
        {passwordTooLong(next) && <li className="text-danger">Máximo 72 caracteres</li>}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primary text-sm" disabled={pending || !allOk}>{pending ? "Guardando…" : hasPassword ? "Cambiar contraseña" : "Crear contraseña"}</button>
        {msg && (
          <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>
            {msg.text}
          </p>
        )}
      </div>
    </form>
  );
}
