"use client";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { useUpload } from "@/components/app/creator/useUpload";
import { FileField, UploadProgress } from "@/components/app/creator/FileField";
import { FormMessage } from "@/components/app/creator/FormMessage";
import { platformInfo, platformLabel } from "@/lib/platforms";
import type { Msg } from "@/lib/creator/result";
import { submitVideo } from "./actions";

/**
 * Formulario para subir un vídeo (o una nueva versión) a una campaña. En modo compacto se abre con un botón y, al
 * enviar, se cierra dejando la confirmación a la vista (#122). Ids únicos por instancia (#127).
 */
export function VideoSubmit({ campaignId, userId, platform, resubmitOf, compact }: { campaignId: string; userId: string; platform: string; resubmitOf?: string; compact?: boolean }) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(!compact);
  const [url, setUrl] = useState("");
  const [caption, setCaption] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const { upload, cancel, state, percent, error } = useUpload("privado");
  const info = platformInfo(platform);

  if (!open) {
    return (
      <div className="flex flex-col items-end gap-1">
        <button type="button" className="btn-secondary text-xs" onClick={() => { setMsg(null); setOpen(true); }}>{resubmitOf ? "Subir nueva versión" : "Subir vídeo"}</button>
        <FormMessage msg={msg} className="text-xs" />
      </div>
    );
  }

  const submit = () =>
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
        setMsg({ ok: true, text: resubmitOf ? "Nueva versión enviada. Te avisamos por email cuando la revisen." : "Vídeo enviado. Te avisamos por email cuando lo revisen." });
        setUrl("");
        setCaption("");
        setFile(null);
        if (compact) setOpen(false);
        router.refresh();
      } else setMsg({ ok: false, text: r.error ?? "No se ha podido enviar." });
    });

  return (
    <div className="w-full space-y-3 rounded-xl border border-white/15 bg-black/30 p-4 text-sm">
      <p className="font-semibold">{resubmitOf ? "Nueva versión del vídeo" : "Subir un vídeo a esta campaña"}</p>
      <div>
        <label className="label" htmlFor={`${id}-url`}>Enlace del vídeo publicado en {platformLabel(platform)}</label>
        <input id={`${id}-url`} className="input" inputMode="url" placeholder={info?.videoExample ?? "https://…"} value={url} onChange={(e) => setUrl(e.target.value)} maxLength={400} />
      </div>
      <div>
        <p className="label" id={`${id}-file-label`}>O el archivo, si aún no está publicado (para que lo revisen antes)</p>
        <FileField label="Elegir el archivo del vídeo" placeholder="Elegir vídeo mp4 / mov (máx. 200 MB)" accept="video/mp4,video/quicktime,video/webm" file={file} onFile={setFile} />
      </div>
      <div>
        <label className="label" htmlFor={`${id}-caption`}>Comentario para el artista (opcional)</label>
        <input id={`${id}-caption`} className="input text-xs" value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={500} />
      </div>
      {state === "uploading" && <UploadProgress percent={percent} onCancel={cancel} />}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-primary text-xs" disabled={pending || (!url.trim() && !file)} onClick={submit}>
          {pending ? (state === "uploading" ? "Subiendo…" : "Enviando…") : "Enviar a revisión"}
        </button>
        {compact && <button type="button" className="btn-ghost text-xs" onClick={() => setOpen(false)} disabled={pending}>Cancelar</button>}
        <FormMessage msg={error ? { ok: false, text: error } : msg} className="text-xs" />
      </div>
    </div>
  );
}
