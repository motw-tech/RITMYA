"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { clearAuthorMismatchAdmin } from "@/app/app/admin/(plataforma)/campanas/publication-actions";

/** «No es otra cuenta» (admin): quita la marca de autor distinto con el motivo, que queda en Actividad. */
export function AuthorMismatchClear({ videoId }: { videoId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  if (msg?.ok) return <p role="status" className="text-ok">{msg.text}</p>;
  if (!open) return <button type="button" className="btn-ghost px-2 text-xs" onClick={() => setOpen(true)}>No es otra cuenta</button>;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2">
      <input className="input max-w-80" aria-label="Por qué no es de otra cuenta" placeholder="Por qué no es de otra cuenta (p. ej. cambió de @)" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      <button
        type="button"
        className="btn-secondary text-xs"
        disabled={pending || note.trim().length < 3}
        onClick={() =>
          start(async () => {
            const r = await clearAuthorMismatchAdmin({ video_id: videoId, note });
            setMsg(r.ok ? { ok: true, text: r.info ?? "Hecho." } : { ok: false, text: r.error ?? "Error" });
            if (r.ok) router.refresh();
          })
        }
      >
        Quitar la marca
      </button>
      <button type="button" className="btn-ghost text-xs" onClick={() => setOpen(false)}>Cancelar</button>
      {msg && !msg.ok && <p role="alert" className="w-full text-danger">{msg.text}</p>}
    </div>
  );
}
