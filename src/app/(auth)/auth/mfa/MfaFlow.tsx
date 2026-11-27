"use client";
import { useState, useTransition } from "react";
import { mfaStartEnroll, mfaVerify } from "@/lib/mfa-actions";
import { FormMessage } from "../../ui";

/**
 * Alta (QR + código) o comprobación (código) de la verificación en dos pasos. `factors`: dispositivos verificados para
 * la comprobación (si hay varios, se elige cuál). `adding`: alta de otro dispositivo (#358).
 */
export function MfaFlow({ mode, factors = [], next, adding = false }: { mode: "enroll" | "challenge"; factors?: { id: string; label: string }[]; next: string; adding?: boolean }) {
  const [factorId, setFactorId] = useState<string | undefined>(factors[0]?.id);
  const [qr, setQr] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [pending, start] = useTransition();

  const begin = () =>
    start(async () => {
      setError(undefined);
      const r = await mfaStartEnroll();
      if (!r.ok || !r.factorId) return setError(r.error ?? "No se pudo empezar.");
      setFactorId(r.factorId);
      setQr(r.qr ?? null);
      setSecret(r.secret ?? null);
    });

  const verify = (e: React.FormEvent) => {
    e.preventDefault();
    if (!factorId) return;
    start(async () => {
      setError(undefined);
      const r = await mfaVerify({ factorId, code, next });
      if (!r.ok) {
        setCode("");
        return setError(r.error ?? "El código no es correcto.");
      }
      window.location.assign(r.redirect ?? "/app/admin");
    });
  };

  if (mode === "enroll" && !factorId) {
    return (
      <div className="mt-6 space-y-4">
        <ol className="list-decimal space-y-1 pl-5 text-sm au-muted text-white/75">
          <li>Instala una app de autenticación en {adding ? "el otro dispositivo" : "tu móvil"}.</li>
          <li>Escanea el código QR que te enseñaremos.</li>
          <li>Escribe el código de 6 cifras que te dé la app.</li>
        </ol>
        <FormMessage error={error} />
        <button type="button" className="vz-auth-primary" onClick={begin} disabled={pending}>
          {pending ? "Preparando…" : "Configurar ahora"}
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={verify} className="mt-6 space-y-4">
      {qr && (
        <div className="space-y-2 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="Código QR para tu app de autenticación" width={180} height={180} className="mx-auto rounded-lg bg-white p-2" />
          {secret && (
            <p className="text-xs au-muted text-white/70">
              ¿No puedes escanearlo? Escribe esta clave: <code className="au-code select-all break-all rounded bg-white/10 px-1 text-white">{secret}</code>
            </p>
          )}
        </div>
      )}
      {factors.length > 1 && (
        <div>
          <label className="au-label mb-1.5 block text-sm font-semibold" htmlFor="mfa-factor">Dispositivo</label>
          <select id="mfa-factor" className="vz-auth-input" value={factorId} onChange={(e) => setFactorId(e.target.value)}>
            {factors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </div>
      )}
      <div>
        <label className="au-label mb-1.5 block text-sm font-semibold" htmlFor="mfa-code">Código de 6 cifras</label>
        <input
          className="vz-auth-input text-center !text-lg tracking-[0.4em]"
          id="mfa-code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          required
          autoFocus
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          aria-invalid={!!error || undefined}
          aria-describedby={error ? "mfa-error" : undefined}
        />
      </div>
      <FormMessage id="mfa-error" error={error} />
      <button className="vz-auth-primary" disabled={pending || code.length !== 6}>
        {pending ? "Comprobando…" : adding ? "Añadir dispositivo" : mode === "enroll" ? "Activar y entrar" : "Verificar y entrar"}
      </button>
    </form>
  );
}
