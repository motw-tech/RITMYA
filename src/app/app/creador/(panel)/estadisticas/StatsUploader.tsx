"use client";
import { useRouter } from "next/navigation";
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
  const router = useRouter();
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
      router.refresh();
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
          className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-10 text-center transition ${file ? "border-brand/60 bg-brand/5" : "border-white/15 hover:border-brand/50 hover:bg-white/[.02]"}`}
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-brand/15 text-brand"><Icon name="upload" size={22} /></span>
          {file ? (
            <>
              <span className="text-sm font-semibold">{file.name}</span>
              <span className="text-xs text-subtle">{(file.size / 1024 / 1024).toFixed(1)} MB · pulsa para cambiarlo</span>
            </>
          ) : (
            <>
              <span className="text-sm font-semibold">Arrastra aquí tu grabación o pulsa para elegirla</span>
              <span className="text-xs text-subtle">mp4, mov o webm · máximo 200 MB · 2 minutos como mucho</span>
            </>
          )}
        </FileField>
      </div>
      <div>
        <label className="label" htmlFor={`${id}-note`}>Algo que debamos saber (opcional)</label>
        <input id={`${id}-note`} className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej.: tengo dos cuentas, esta es la principal" maxLength={500} />
      </div>
      {state === "uploading" && <UploadProgress percent={percent} onCancel={cancel} />}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" disabled={!file || pending} onClick={submit}>
          {pending ? (state === "uploading" ? "Subiendo… no cierres la página" : "Guardando…") : "Enviar estadísticas"}
        </button>
        <FormMessage msg={error ? { ok: false, text: error } : msg} />
      </div>
    </div>
  );
}

/** Borrar una grabación pendiente, con confirmación; si falla, el error se ve y se puede reintentar (#118). */
export function DeleteUploadButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  return (
    <span className="flex flex-col items-end gap-1">
      <ConfirmButton label="Borrar" question="¿Borrar esta grabación?" confirmLabel="Sí, borrar" pending={pending} onConfirm={() => start(async () => { setMsg(null); const r = await deleteStatsUpload(id); if (r.ok) router.refresh(); else setMsg({ ok: false, text: r.error ?? "No se ha podido borrar." }); })} />
      <FormMessage msg={msg} className="text-xs" />
    </span>
  );
}
