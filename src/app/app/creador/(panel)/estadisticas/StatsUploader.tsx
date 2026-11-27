"use client";
import { useId, useRef, useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { useUpload } from "@/components/app/creator/useUpload";
import { FileField, UploadProgress } from "@/components/app/creator/FileField";
import { FormMessage } from "@/components/app/creator/FormMessage";
import { ConfirmButton } from "@/components/app/creator/ConfirmButton";
import type { Msg } from "@/lib/creator/result";
import { deleteStatsUpload, registerStatsUpload } from "./actions";

/** Duración del vídeo en segundos (null si el navegador no la puede leer). */
function videoDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    const done = (d: number | null) => {
      URL.revokeObjectURL(url);
      resolve(d);
    };
    v.preload = "metadata";
    v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? v.duration : null);
    v.onerror = () => done(null);
    v.src = url;
  });
}

/** Máximo de la grabación que se pide: 2 minutos (con 15 s de margen). */
const MAX_SECONDS = 135;

export function StatsUploader({ userId }: { userId: string }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const { upload, cancel, state, percent, error } = useUpload("privado");

  const pick = async (f: File | null) => {
    setMsg(null);
    if (f) {
      const secs = await videoDuration(f);
      if (secs != null && secs > MAX_SECONDS) {
        setFile(null);
        if (input.current) input.current.value = "";
        return setMsg({ ok: false, text: `La grabación dura ${Math.floor(Math.round(secs) / 60)}:${String(Math.round(secs) % 60).padStart(2, "0")} min: como mucho 2 minutos. Recórtala o vuelve a grabar solo lo que pedimos.` });
      }
    }
    setFile(f);
  };

  const submit = () => {
    if (!file) return;
    setMsg(null);
    start(async () => {
      const up = await upload(file, `${userId}/stats`, { maxMb: 200, accept: /^video\/(mp4|quicktime|webm)$/, acceptText: "Sube un vídeo mp4, mov o webm (grabación de pantalla)." });
      if (!up) return;
      const r = await registerStatsUpload({ path: up.path, note });
      if (!r.ok) return setMsg({ ok: false, text: r.error ?? "No se ha podido guardar." });
      setFile(null);
      setNote("");
      if (input.current) input.current.value = "";
      setMsg({ ok: true, text: "¡Recibido! Lo revisamos y te avisamos por email." });
    });
  };

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void pick(e.dataTransfer.files?.[0] ?? null);
        }}
      >
        <FileField
          label="Elegir la grabación de tus estadísticas"
          placeholder=""
          accept="video/mp4,video/quicktime,video/webm"
          file={file}
          onFile={(f) => void pick(f)}
          inputRef={input}
          className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed px-5 py-7 text-center transition md:py-9 ${file ? "border-brand bg-brand/5" : "border-foreground/25 hover:border-brand hover:bg-foreground/[0.03]"}`}
        >
          <Icon name="upload" size={20} className="text-foreground" />
          {file ? (
            <>
              <span className="break-all text-sm font-bold">{file.name}</span>
              <span className="text-xs text-muted">{(file.size / 1024 / 1024).toFixed(1)} MB · pulsa para cambiarlo</span>
            </>
          ) : (
            <>
              {/* Diseño: en la web, «Arrastra aquí…»; en la app (sin arrastrar), «Subir grabación». */}
              <span className="text-sm font-bold"><span className="vz-web-only">Arrastra aquí tu grabación o pulsa para elegirla</span><span className="vz-app-only">Subir grabación</span></span>
              <span className="text-xs text-muted">mp4, mov o webm · máximo 200 MB · 2 minutos</span>
            </>
          )}
        </FileField>
      </div>
      <div>
        <label className="sr-only" htmlFor={`${id}-note`}>Algo que debamos saber (opcional)</label>
        <textarea id={`${id}-note`} className="input min-h-[70px] resize-y" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Algo que debamos saber (opcional)" maxLength={500} />
      </div>
      {state === "uploading" && <UploadProgress percent={percent} onCancel={cancel} />}
      <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center">
        <button type="button" className="vz-app-btn w-full md:w-auto md:!min-h-11 md:!rounded-xl md:!text-[15px]" disabled={!file || pending} onClick={submit}>
          {pending ? (state === "uploading" ? "Subiendo… no cierres la página" : "Guardando…") : "Enviar estadísticas"}
        </button>
        <FormMessage msg={error ? { ok: false, text: error } : msg} />
      </div>
    </div>
  );
}

/** Borrar una grabación pendiente, con confirmación; si falla, el error se ve y se puede reintentar (#118). */
export function DeleteUploadButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  return (
    <span className="flex flex-col items-end gap-1">
      <ConfirmButton label="Borrar" question="¿Borrar esta grabación?" confirmLabel="Sí, borrar" pending={pending} onConfirm={() => start(async () => { setMsg(null); const r = await deleteStatsUpload(id); if (!r.ok) setMsg({ ok: false, text: r.error ?? "No se ha podido borrar." }); })} />
      <FormMessage msg={msg} className="text-xs" />
    </span>
  );
}
