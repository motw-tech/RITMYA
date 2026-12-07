"use client";
import { useState, useTransition } from "react";
import { unblockAdmin } from "@/app/app/block-actions";

/** Admin: quita un bloqueo antiguo («Bloquear» ya no existe desde el 06/12/2026; los que había se ven como historial). */
export function UnblockButton({ id, label = "Quitar" }: { id: string; label?: string }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  if (msg?.ok) return <span className="text-xs text-muted" role="status">{msg.text}</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        className="btn-ghost px-2 text-xs"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await unblockAdmin(id);
            setMsg(r.ok ? { ok: true, text: r.info ?? "Hecho." } : { ok: false, text: r.error ?? "No se ha podido." });
          })
        }
      >
        {pending ? "…" : label}
      </button>
      {msg && !msg.ok && <span role="alert" className="text-xs text-danger">{msg.text}</span>}
    </span>
  );
}
