"use client";
import { useState, useTransition } from "react";
import { startViewAs } from "@/lib/view-as";

/** Botón de «Ver como»: la acción pone el modo vista y el navegador abre el panel con una navegación normal. */
export function ViewAsSubmit({ userId, label, className }: { userId: string; label: string; className: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline">
      <button
        type="button"
        className={className}
        disabled={pending}
        title="Abre el panel tal y como lo ve esta persona. Solo lectura."
        onClick={() => start(async () => {
          setError(null);
          const fd = new FormData();
          fd.set("user_id", userId);
          try {
            const r = await startViewAs(fd);
            if ("error" in r) setError(r.error);
            else window.location.assign(r.url);
          } catch {
            setError("No se ha podido abrir su panel. Inténtalo de nuevo.");
          }
        })}
      >
        👁 {pending ? "Abriendo…" : label}
      </button>
      {error && <span role="alert" className="ml-2 text-xs text-danger">{error}</span>}
    </span>
  );
}
