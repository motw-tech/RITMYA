"use client";
import { useState, useTransition } from "react";
import { cleanupUnusedMedia } from "./actions";

export function CleanupButton() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        className="btn-secondary"
        disabled={pending}
        onClick={() =>
          start(async () => {
            if (!window.confirm("¿Borrar del almacenamiento los archivos de la web que no usa ninguna sección?")) return;
            const r = await cleanupUnusedMedia();
            setMsg(r.ok ? { ok: true, text: r.removed ? `Borrados ${r.removed} archivos sin usar.` : "No había archivos sin usar." } : { ok: false, text: r.error ?? "No se pudo limpiar" });
          })
        }
      >
        {pending ? "Limpiando…" : "Limpiar archivos no usados"}
      </button>
      {msg && (
        <p className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`} role="status">
          {msg.text}
        </p>
      )}
    </div>
  );
}
