"use client";
import { useState, useTransition } from "react";
import { restoreVersion } from "./actions";
import type { SectionKey } from "./sections";

export function RestoreButton({ sectionKey, logId }: { sectionKey: SectionKey; logId: number }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-2">
      {error && <span className="text-xs text-danger" role="alert">{error}</span>}
      <button
        type="button"
        className="btn-ghost text-xs"
        disabled={pending}
        onClick={() =>
          start(async () => {
            if (!window.confirm("¿Publicar de nuevo esta versión? Sustituye a la actual.")) return;
            const r = await restoreVersion(sectionKey, logId);
            if (r.ok) window.location.reload();
            else setError(r.error ?? "No se pudo restaurar");
          })
        }
      >
        {pending ? "Restaurando…" : "Restaurar"}
      </button>
    </span>
  );
}
