"use client";
import { useRef, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import { deleteMediaFile, saveHeroVideos, type HeroVideo, type VideoListKey } from "../_shared/media-actions";

type Row = HeroVideo & { _id: string; _uploading?: number | null; _path?: string };

const BUCKET = "media";
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
/** Nombre único dentro de hero/ (fuera del componente: el linter de React lo exige). */
function mediaPath(folder: string, name: string) {
  const stamp = new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);
  const rand = (globalThis.crypto?.randomUUID?.() ?? String(Date.now())).slice(0, 8);
  return `${folder}/${stamp}-${rand}-${slug(name)}`;
}
const pathFromUrl = (url?: string) => {
  if (!url) return undefined;
  const m = url.match(/\/object\/public\/media\/(.+)$/);
  return m ? decodeURIComponent(m[1]) : undefined;
};

export function VideoManager({ initial, configKey = "public.hero_videos", folder = "hero", saveLabel = "Guardar y publicar", savedText = "Guardado. La home ya muestra estos vídeos." }: { initial: HeroVideo[]; configKey?: VideoListKey; folder?: string; saveLabel?: string; savedText?: string }) {
  const [rows, setRows] = useState<Row[]>(initial.map((v, i) => ({ ...v, _id: `r${i}`, _path: pathFromUrl(v.src) })));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const counter = useRef(initial.length);

  const update = (id: string, patch: Partial<Row>) => setRows((xs) => xs.map((r) => (r._id === id ? { ...r, ...patch } : r)));
  const move = (id: string, dir: -1 | 1) =>
    setRows((xs) => {
      const i = xs.findIndex((r) => r._id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= xs.length) return xs;
      const copy = [...xs];
      [copy[i], copy[j]] = [copy[j], copy[i]];
      return copy;
    });
  const add = () => setRows((xs) => [...xs, { _id: `r${++counter.current}`, handle: "", caption: "", sound: "", likes: "", comments: "", shares: "" }]);
  const remove = async (row: Row) => {
    if (row._path) await deleteMediaFile(row._path);
    setRows((xs) => xs.filter((r) => r._id !== row._id));
  };

  const upload = async (row: Row, file: File, kind: "src" | "poster") => {
    if (kind === "src" && !/^video\/(mp4|webm)$/.test(file.type)) return setMsg({ ok: false, text: "Sube un mp4 o webm." });
    if (kind === "poster" && !/^image\//.test(file.type)) return setMsg({ ok: false, text: "La portada debe ser una imagen." });
    if (file.size > 100 * 1024 * 1024) return setMsg({ ok: false, text: "Máximo 100 MB por archivo." });
    const supabase = createClient();
    const path = mediaPath(folder, file.name || kind);
    update(row._id, { _uploading: 1 });
    setMsg(null);
    const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false, cacheControl: "31536000" });
    if (error) {
      update(row._id, { _uploading: null });
      return setMsg({ ok: false, text: `No se pudo subir: ${error.message}` });
    }
    const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
    if (kind === "src") {
      if (row._path) await deleteMediaFile(row._path);
      update(row._id, { src: data.publicUrl, _path: path, _uploading: null });
    } else {
      update(row._id, { poster: data.publicUrl, _uploading: null });
    }
  };

  const save = () =>
    start(async () => {
      const r = await saveHeroVideos(rows.map((row) => ({ src: row.src, poster: row.poster, handle: row.handle, caption: row.caption, sound: row.sound, likes: row.likes, comments: row.comments, shares: row.shares })), configKey);
      setMsg(r.ok ? { ok: true, text: savedText } : { ok: false, text: r.error ?? "Error" });
    });

  return (
    <div className="space-y-4">
      {rows.length === 0 && <div className="card text-sm text-muted">Todavía no hay vídeos. La home muestra tarjetas ilustrativas marcadas como “Ejemplo”.</div>}
      {rows.map((row, i) => (
        <div key={row._id} className="card grid gap-4 md:grid-cols-[140px_1fr]">
          <div>
            <div className="relative aspect-[9/16] w-full overflow-hidden rounded-xl bg-foreground">
              {row.src ? (
                <video src={row.src} poster={row.poster || undefined} className="h-full w-full object-cover" muted playsInline controls preload="metadata" />
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-white/70">Sin vídeo</div>
              )}
              {row._uploading && <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-xs text-white">Subiendo…</div>}
            </div>
            <label className="btn-secondary mt-2 w-full cursor-pointer text-xs">
              {row.src ? "Cambiar vídeo" : "Subir mp4"}
              <input type="file" accept="video/mp4,video/webm" className="hidden" onChange={(e) => e.target.files?.[0] && upload(row, e.target.files[0], "src")} />
            </label>
            <label className="btn-ghost mt-1 w-full cursor-pointer text-xs">
              {row.poster ? "Cambiar portada" : "Portada (opcional)"}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && upload(row, e.target.files[0], "poster")} />
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Usuario</label>
              <input className="input" value={row.handle} onChange={(e) => update(row._id, { handle: e.target.value })} placeholder="@creadora" />
            </div>
            <div>
              <label className="label">Sonido</label>
              <input className="input" value={row.sound ?? ""} onChange={(e) => update(row._id, { sound: e.target.value })} placeholder="Artista · Canción" />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Texto del vídeo</label>
              <input className="input" value={row.caption ?? ""} onChange={(e) => update(row._id, { caption: e.target.value })} placeholder="Cuál creéis que es el tema del verano?" />
            </div>
            <div className="grid grid-cols-3 gap-3 sm:col-span-2">
              <div><label className="label">Likes</label><input className="input" value={row.likes ?? ""} onChange={(e) => update(row._id, { likes: e.target.value })} placeholder="2.878" /></div>
              <div><label className="label">Comentarios</label><input className="input" value={row.comments ?? ""} onChange={(e) => update(row._id, { comments: e.target.value })} placeholder="20" /></div>
              <div><label className="label">Compartidos</label><input className="input" value={row.shares ?? ""} onChange={(e) => update(row._id, { shares: e.target.value })} placeholder="175" /></div>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
              <button type="button" className="btn-ghost text-xs" onClick={() => move(row._id, -1)} disabled={i === 0}>↑ Subir</button>
              <button type="button" className="btn-ghost text-xs" onClick={() => move(row._id, 1)} disabled={i === rows.length - 1}>↓ Bajar</button>
              <button type="button" className="btn-ghost text-xs text-danger" onClick={() => remove(row)}>Quitar</button>
              <span className="ml-auto text-xs text-muted">Posición {i + 1}</span>
            </div>
          </div>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-secondary" onClick={add} disabled={rows.length >= 12}>+ Añadir vídeo</button>
        <button type="button" className="btn-primary" onClick={save} disabled={pending || rows.some((r) => r._uploading)}>
          {pending ? "Guardando…" : saveLabel}
        </button>
        {msg && <p className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
      </div>
      <p className="help">Consejo: clips de 6–10 segundos, en vertical, sin texto importante en los bordes. El orden de aquí es el orden en la home.</p>
    </div>
  );
}
