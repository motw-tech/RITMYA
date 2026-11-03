"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { useUpload } from "@/components/app/creator/useUpload";
import { submitVideo } from "../actions";

export function VideoSubmit({ campaignId, userId, resubmitOf, compact }: { campaignId: string; userId: string; resubmitOf?: string; compact?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(!compact);
  const [url, setUrl] = useState("");
  const [caption, setCaption] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const { upload, progress, error } = useUpload("privado");

  if (!open) return <button className="btn-secondary text-xs" onClick={() => setOpen(true)}>{resubmitOf ? "Subir nueva versión" : "Subir vídeo"}</button>;

  return (
    <div className="space-y-3 rounded-xl border border-white/15 bg-black/30 p-4 text-sm">
      <p className="font-semibold">{resubmitOf ? "Nueva versión del vídeo" : "Subir un vídeo a esta campaña"}</p>
      <div>
        <label className="label" htmlFor={`url-${campaignId}`}>Enlace del vídeo publicado en TikTok</label>
        <input id={`url-${campaignId}`} className="input" placeholder="https://www.tiktok.com/@tuusuario/video/…" value={url} onChange={(e) => setUrl(e.target.value)} />
      </div>
      <div>
        <label className="label">O el archivo, si aún no está publicado (para que lo revisen antes)</label>
        <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-white/20 px-3 py-2 text-xs hover:border-brand/60">
          <Icon name="upload" size={16} className="text-brand" />
          <span className="truncate">{file ? `${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB)` : "Elegir vídeo mp4 / mov (máx. 200 MB)"}</span>
          <input type="file" accept="video/mp4,video/quicktime,video/webm" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
      </div>
      <input className="input text-xs" placeholder="Comentario para el artista (opcional)" value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={500} />
      <div className="flex flex-wrap items-center gap-2">
        <button
          className="btn-primary text-xs"
          disabled={pending || (!url.trim() && !file)}
          onClick={() =>
            start(async () => {
              setMsg(null);
              let path: string | undefined;
              if (file) {
                const up = await upload(file, `${userId}/videos`, { maxMb: 200, accept: /^video\/(mp4|quicktime|webm)$/, acceptText: "Sube un mp4, mov o webm." });
                if (!up) return;
                path = up.path;
              }
              const r = await submitVideo({ campaign_id: campaignId, video_url: url.trim(), file_path: path, caption, resubmit_of: resubmitOf });
              if (r.ok) {
                setMsg({ ok: true, text: "Enviado. Te avisamos por email cuando lo revisen." });
                setUrl("");
                setCaption("");
                setFile(null);
                if (compact) setOpen(false);
                router.refresh();
              } else setMsg({ ok: false, text: r.error ?? "Error" });
            })
          }
        >
          {pending ? (progress === "uploading" ? "Subiendo…" : "Enviando…") : "Enviar a revisión"}
        </button>
        {compact && <button className="btn-ghost text-xs" onClick={() => setOpen(false)}>Cancelar</button>}
        {(error || msg) && <span className={`text-xs ${msg?.ok ? "text-ok" : "text-danger"}`}>{error ?? msg?.text}</span>}
      </div>
    </div>
  );
}
