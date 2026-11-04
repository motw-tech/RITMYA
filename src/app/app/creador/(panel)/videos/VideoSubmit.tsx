"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { useUpload } from "@/components/app/creator/useUpload";
import { submitVideo } from "../actions";

/**
 * Subida del BORRADOR (#291): el archivo del vídeo SIN publicar. El artista lo aprueba (o pide cambios) antes de
 * que se publique; después el creador lo publica y pega el enlace (PublicationStep).
 */
export function VideoSubmit({ campaignId, userId, resubmitOf, compact }: { campaignId: string; userId: string; resubmitOf?: string; compact?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(!compact);
  const [caption, setCaption] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const { upload, progress, error } = useUpload("privado");

  if (!open) return <button className="btn-secondary text-xs" onClick={() => setOpen(true)}>{resubmitOf ? "Subir nueva versión" : "Subir borrador"}</button>;

  return (
    <div className="space-y-3 rounded-xl border border-white/15 bg-black/30 p-4 text-sm">
      <p className="font-semibold">{resubmitOf ? "Nueva versión del borrador" : "Subir el borrador del vídeo"}</p>
      <p className="text-xs text-white/55">Sube el vídeo <strong className="text-white/80">sin publicarlo</strong>. Cuando el artista lo apruebe, lo publicas en tu red y pegas aquí el enlace.</p>
      <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-white/20 px-3 py-2 text-xs hover:border-brand/60">
        <Icon name="upload" size={16} className="text-brand" />
        <span className="truncate">{file ? `${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB)` : "Elegir vídeo mp4 / mov (máx. 200 MB)"}</span>
        <input type="file" accept="video/mp4,video/quicktime,video/webm" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      <input className="input text-xs" placeholder="Comentario para el artista (opcional)" value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={500} />
      <div className="flex flex-wrap items-center gap-2">
        <button
          className="btn-primary text-xs"
          disabled={pending || !file}
          onClick={() =>
            start(async () => {
              setMsg(null);
              if (!file) return;
              const up = await upload(file, `${userId}/videos`, { maxMb: 200, accept: /^video\/(mp4|quicktime|webm)$/, acceptText: "Sube un mp4, mov o webm." });
              if (!up) return;
              const r = await submitVideo({ campaign_id: campaignId, file_path: up.path, caption, resubmit_of: resubmitOf });
              if (r.ok) {
                setMsg({ ok: true, text: "Borrador enviado. Te avisamos por email cuando lo revisen." });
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
