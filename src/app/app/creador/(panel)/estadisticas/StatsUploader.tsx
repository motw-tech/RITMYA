"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { useUpload } from "@/components/app/creator/useUpload";
import { deleteStatsUpload, registerStatsUpload } from "../actions";

export function StatsUploader({ userId }: { userId: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const { upload, progress, error } = useUpload("privado");

  const submit = () => {
    if (!file) return;
    setMsg(null);
    start(async () => {
      const up = await upload(file, `${userId}/stats`, { maxMb: 200, accept: /^video\/(mp4|quicktime|webm)$/, acceptText: "Sube un vídeo mp4, mov o webm (grabación de pantalla)." });
      if (!up) return;
      const r = await registerStatsUpload({ path: up.path, note });
      if (!r.ok) return setMsg({ ok: false, text: r.error ?? "Error" });
      setFile(null);
      setNote("");
      if (input.current) input.current.value = "";
      setMsg({ ok: true, text: "¡Recibido! Lo revisamos y te avisamos por email." });
      router.refresh();
    });
  };

  return (
    <div className="space-y-4">
      <label
        className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-10 text-center transition ${file ? "border-brand/60 bg-brand/5" : "border-white/15 hover:border-brand/50 hover:bg-white/[.02]"}`}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer.files?.[0];
          if (f) setFile(f);
        }}
      >
        <input ref={input} type="file" accept="video/mp4,video/quicktime,video/webm" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-brand/15 text-brand"><Icon name="upload" size={22} /></span>
        {file ? (
          <>
            <p className="text-sm font-semibold">{file.name}</p>
            <p className="text-xs text-white/50">{(file.size / 1024 / 1024).toFixed(1)} MB · pulsa para cambiarlo</p>
          </>
        ) : (
          <>
            <p className="text-sm font-semibold">Arrastra aquí tu grabación o pulsa para elegirla</p>
            <p className="text-xs text-white/50">mp4, mov o webm · máximo 200 MB · 2 minutos como mucho</p>
          </>
        )}
      </label>
      <div>
        <label className="label" htmlFor="note">Algo que debamos saber (opcional)</label>
        <input id="note" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej.: tengo dos cuentas, esta es la principal" maxLength={500} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primary" disabled={!file || pending} onClick={submit}>
          {pending ? (progress === "uploading" ? "Subiendo… no cierres la página" : "Guardando…") : "Enviar estadísticas"}
        </button>
        {(error || msg) && <p className={`text-sm ${msg?.ok ? "text-ok" : "text-danger"}`}>{error ?? msg?.text}</p>}
      </div>
    </div>
  );
}

export function DeleteUploadButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [arm, setArm] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (err) return <span className="text-xs text-danger">{err}</span>;
  if (!arm) return <button className="text-xs text-white/40 hover:text-danger" onClick={() => setArm(true)}>Borrar</button>;
  return (
    <span className="flex items-center gap-2 text-xs">
      <button className="font-semibold text-danger disabled:opacity-50" disabled={pending} onClick={() => start(async () => { const r = await deleteStatsUpload(id); if (r.ok) router.refresh(); else setErr(r.error ?? "Error"); })}>
        {pending ? "Borrando…" : "Sí, borrar"}
      </button>
      <button className="text-white/40 hover:text-white" onClick={() => setArm(false)}>No</button>
    </span>
  );
}
