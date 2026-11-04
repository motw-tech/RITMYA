"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { mfaUnenroll } from "@/lib/mfa-actions";

/** `last`: es el único dispositivo (quitarlo desactiva la verificación en dos pasos). */
export function MfaRemoveButton({ factorId, last }: { factorId: string; last: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <span className="flex items-center gap-2">
      <button
        type="button"
        className="btn-ghost text-xs text-danger"
        disabled={pending}
        onClick={() => {
          if (!confirm(last ? "¿Quitar la verificación en dos pasos? Tu cuenta quedará protegida solo por la contraseña." : "¿Quitar este dispositivo? Podrás seguir entrando con el otro.")) return;
          start(async () => {
            const r = await mfaUnenroll({ factorId });
            if (!r.ok) return setError(r.error ?? "Error");
            router.refresh();
          });
        }}
      >
        {pending ? "Quitando…" : "Quitar"}
      </button>
      {error && (
        <span role="alert" className="text-xs text-danger">
          {error}
        </span>
      )}
    </span>
  );
}
