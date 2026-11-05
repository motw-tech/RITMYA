"use client";
import { useState, useTransition } from "react";
import { restoreVersion } from "./actions";
import type { SectionKey } from "./sections";

/**
 * Restaurar una versión del historial. La confirmación avisa si hay un borrador pendiente (se descarta al publicar) y,
 * en Legal, de que se volverá a pedir la aceptación de los términos. `version` = la de la sección al cargar la página.
 */
export function RestoreButton({ sectionKey, logId, hasDraft, version }: { sectionKey: SectionKey; logId: number; hasDraft: boolean; version: string }) {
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
            const notes = [
              "¿Publicar de nuevo esta versión? Sustituye a la actual.",
              hasDraft ? "Hay un borrador sin publicar en esta sección: se descartará." : "",
              sectionKey === "public.legal" ? "Es una publicación nueva de los textos legales: se volverá a pedir a creadores y artistas que acepten los términos." : "",
            ];
            if (!window.confirm(notes.filter(Boolean).join("\n\n"))) return;
            const r = await restoreVersion(sectionKey, logId, version);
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
