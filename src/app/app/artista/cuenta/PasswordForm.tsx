"use client";
import { useState, useTransition } from "react";
import { changeMyPassword } from "../actions";

export function PasswordForm() {
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await changeMyPassword({ password: pw });
          setMsg(r.ok ? { ok: true, text: "Contraseña guardada." } : { ok: false, text: r.error ?? "Error" });
          if (r.ok) setPw("");
        });
      }}
    >
      <div className="flex-1">
        <label className="label" htmlFor="pw">Nueva contraseña</label>
        <input id="pw" type="password" className="input" value={pw} onChange={(e) => setPw(e.target.value)} minLength={8} autoComplete="new-password" />
      </div>
      <button className="btn-primary" disabled={pending || pw.length < 8}>{pending ? "Guardando…" : "Guardar"}</button>
      {msg && <p className={`w-full text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
    </form>
  );
}
