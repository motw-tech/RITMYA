"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { submitPublication } from "./publication-actions";

/** Pegar (o corregir) el enlace del vídeo publicado tras la aprobación del borrador. */
export function PublicationStep({ videoId, retry }: { videoId: string; retry?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(!retry);
  const [url, setUrl] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  if (!open) return <button className="btn-secondary text-xs" onClick={() => setOpen(true)}>Pegar otro enlace</button>;
  return (
    <div className="mt-2 flex w-full flex-wrap items-center gap-2 text-xs">
      <Icon name="link" size={14} className="text-brand" />
      <input
        className="input min-w-0 flex-1 text-xs"
        placeholder="Enlace del vídeo publicado (TikTok, Instagram o YouTube)"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        aria-label="Enlace del vídeo publicado"
      />
      <button
        className="btn-primary text-xs"
        disabled={pending || url.trim().length < 10}
        onClick={() =>
          start(async () => {
            const r = await submitPublication({ video_id: videoId, url });
            setMsg({ ok: r.ok, text: r.info ?? r.error ?? "" });
            if (r.ok) {
              setUrl("");
              router.refresh();
            }
          })
        }
      >
        {pending ? "Enviando…" : "Enviar enlace"}
      </button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`w-full ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
    </div>
  );
}
