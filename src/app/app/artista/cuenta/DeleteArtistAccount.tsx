"use client";
import { useId, useState, useTransition } from "react";
import { deleteMyArtistAccount } from "./actions";

/** Borrar la cuenta (artista o sello). Se confirma escribiendo BORRAR y, si la cuenta tiene contraseña, con ella. */
export function DeleteArtistAccount({ hasPassword, alone }: { hasPassword: boolean; alone: boolean }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ready = confirm === "BORRAR" && (!hasPassword || password.length > 0);

  if (!open) {
    return (
      <button type="button" className="btn-ghost text-xs text-danger" onClick={() => setOpen(true)}>
        Borrar mi cuenta
      </button>
    );
  }
  return (
    <div className="rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm" role="group" aria-labelledby={`${id}-t`}>
      <p id={`${id}-t`} className="font-semibold">Esto borra tu cuenta y tus datos personales. No se puede deshacer.</p>
      <p className="mt-1 text-subtle">
        {alone
          ? "Eres la única persona de tu organización: quedará pausada y conservaremos sus campañas y movimientos el tiempo que exige la ley. Si queda saldo, escríbenos a hola@ritmya.com y te lo devolvemos."
          : "Tu organización sigue funcionando con el resto de su equipo; si eras la propietaria, lo pasa a ser otra persona."}{" "}
        Escribe <strong>BORRAR</strong>
        {hasPassword ? " y tu contraseña" : ""} para confirmar.{!hasPassword && " Por seguridad, tienes que haber entrado hace menos de 15 minutos."}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input className="input max-w-40" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="BORRAR" aria-label="Escribe BORRAR para confirmar" />
        {hasPassword && <input type="password" className="input max-w-52" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Tu contraseña" aria-label="Tu contraseña actual" autoComplete="current-password" maxLength={200} />}
        <button
          type="button"
          className="btn-primary bg-danger text-xs hover:bg-danger"
          disabled={pending || !ready}
          onClick={() =>
            start(async () => {
              setError(null);
              const r = await deleteMyArtistAccount({ confirm, password: hasPassword ? password : undefined });
              if (r.ok) window.location.assign(window.location.origin + (/RitmyaApp/.test(navigator.userAgent) ? "/entrar?adios=1" : "/?adios=1"));
              else setError(r.error ?? "No se ha podido borrar la cuenta.");
            })
          }
        >
          {pending ? "Borrando…" : "Borrar definitivamente"}
        </button>
        <button type="button" className="btn-ghost text-xs" onClick={() => setOpen(false)} disabled={pending}>
          Cancelar
        </button>
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-danger">{error}</p>}
    </div>
  );
}
