"use client";
import { useState } from "react";
import type { HeroVideoItem, MediaFolder } from "@/lib/site-content";
import { Field, MediaPicker, moveItem, RowTools, SaveBar, useSectionEditor } from "../_shared/editor";
import { posterFromVideo, uploadMedia } from "../_shared/upload";

type Row = HeroVideoItem;

/**
 * Lista de vídeos verticales (móvil de la home o fondo de la pantalla de acceso).
 * Al subir un vídeo se genera su portada con el primer fotograma (se puede cambiar). Quitar o cambiar un archivo
 * no lo borra hasta guardar: si no guardas, la web sigue con lo publicado.
 */
export function VideoManager({
  initial,
  configKey = "public.hero_videos",
  folder = "hero",
  saveLabel = "Publicar",
  hasDraft = false,
  version,
}: {
  initial: HeroVideoItem[];
  configKey?: "public.hero_videos" | "public.auth_videos";
  folder?: MediaFolder;
  saveLabel?: string;
  /** Compatibilidad con Admin → Registro y acceso: el mensaje de guardado ahora es común. */
  savedText?: string;
  hasDraft?: boolean;
  version: string;
}) {
  const ed = useSectionEditor<Row[]>(configKey, initial, { hasDraft, version });
  const [busy, setBusy] = useState(0);
  const rows = ed.value;
  const upd = (i: number, p: Partial<Row>) => ed.set((xs) => xs.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const err = (text: string) => ed.setMsg({ ok: false, text });
  const track = (on: boolean) => setBusy((n) => n + (on ? 1 : -1));

  /**
   * Tras subir el vídeo, si no tiene portada propia se genera y se sube una con su primer fotograma. La portada se
   * pone en la fila que tiene ESE vídeo (cada subida tiene una URL única), no en la posición i: si mientras se genera
   * se reordena o se quita una fila, no acaba en otra.
   */
  const onVideo = async (i: number, url: string | undefined, file?: File) => {
    upd(i, { src: url });
    if (!url || !file || rows[i]?.poster) return;
    track(true);
    const poster = await posterFromVideo(file);
    const r = poster ? await uploadMedia(poster, folder, "image") : null;
    track(false);
    if (r?.ok) ed.set((xs) => xs.map((x) => (x.src === url && !x.poster ? { ...x, poster: r.url } : x)));
    else err("No se pudo generar la portada del vídeo: súbela a mano.");
  };

  return (
    <div className="space-y-4">
      {rows.length === 0 && (
        <div className="card text-sm text-muted">
          {configKey === "public.auth_videos"
            ? "Todavía no hay vídeos. La pantalla de acceso usa los vídeos del móvil de la home y, si tampoco hay, tarjetas de color."
            : "Todavía no hay vídeos. El móvil de la home muestra tarjetas de color marcadas como “Ejemplo”, sin cifras."}
        </div>
      )}
      {rows.map((row, i) => (
        <fieldset key={i} className="card grid grid-cols-1 gap-4 md:grid-cols-[160px_minmax(0,1fr)]">
          <legend className="sr-only">Vídeo {i + 1}</legend>
          <div className="space-y-3">
            <div className="relative aspect-[9/16] w-full overflow-hidden rounded-xl bg-foreground">
              {row.src ? (
                <video src={row.src} poster={row.poster || undefined} className="h-full w-full object-cover" muted playsInline controls preload="none" aria-label={`Vista previa del vídeo ${i + 1}`} />
              ) : row.poster ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={row.poster} alt="" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-white/70">Sin vídeo</div>
              )}
            </div>
            <MediaPicker label="Vídeo" kind="video" folder={folder} value={row.src} previewClass="hidden" emptyLabel="Subir mp4" onChange={(url, file) => onVideo(i, url, file)} onError={err} onBusy={track} help="Vertical 9:16, 720×1280, H.264, 1–2 Mbps, 6–10 s." />
            <MediaPicker label="Portada" folder={folder} value={row.poster} previewClass="hidden" onChange={(url) => upd(i, { poster: url })} onError={err} onBusy={track} help="Se genera sola al subir el vídeo." />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Usuario">{(p) => <input {...p} className="input" maxLength={60} value={row.handle} onChange={(e) => upd(i, { handle: e.target.value })} placeholder="@creadora" />}</Field>
            <Field label="Sonido">{(p) => <input {...p} className="input" maxLength={120} value={row.sound ?? ""} onChange={(e) => upd(i, { sound: e.target.value })} placeholder="Artista · Canción" />}</Field>
            <Field className="sm:col-span-2" label="Texto del vídeo">{(p) => <input {...p} className="input" maxLength={200} value={row.caption ?? ""} onChange={(e) => upd(i, { caption: e.target.value })} placeholder="Cuál creéis que es el tema del verano?" />}</Field>
            <Field className="sm:col-span-2" label="Descripción para lectores de pantalla (opcional)" help="Qué se ve en el vídeo. Si la dejas vacía se usa el usuario y el texto.">
              {(p) => <input {...p} className="input" maxLength={140} value={row.alt ?? ""} onChange={(e) => upd(i, { alt: e.target.value })} />}
            </Field>
            <div className="grid grid-cols-3 gap-3 sm:col-span-2">
              <Field label="Likes">{(p) => <input {...p} className="input" maxLength={20} value={row.likes ?? ""} onChange={(e) => upd(i, { likes: e.target.value })} placeholder="2.878" />}</Field>
              <Field label="Comentarios">{(p) => <input {...p} className="input" maxLength={20} value={row.comments ?? ""} onChange={(e) => upd(i, { comments: e.target.value })} placeholder="20" />}</Field>
              <Field label="Compartidos">{(p) => <input {...p} className="input" maxLength={20} value={row.shares ?? ""} onChange={(e) => upd(i, { shares: e.target.value })} placeholder="175" />}</Field>
            </div>
            <p className="help sm:col-span-2">Pon las cifras reales del vídeo publicado (o déjalas vacías).</p>
            <RowTools i={i} n={rows.length} onMove={(d) => ed.set((xs) => moveItem(xs, i, d))} onRemove={() => ed.set((xs) => xs.filter((_, k) => k !== i))} />
          </div>
        </fieldset>
      ))}
      <button type="button" className="btn-secondary" onClick={() => ed.set((xs) => [...xs, { handle: "", caption: "", sound: "", likes: "", comments: "", shares: "" }])} disabled={rows.length >= 12}>
        + Añadir vídeo
      </button>
      <SaveBar ed={ed} previewPath={configKey === "public.auth_videos" ? "/entrar" : "/"} busy={busy > 0} publishLabel={saveLabel} />
      <p className="help">Consejo: clips de 6–10 segundos, en vertical, sin texto importante en los bordes. El orden de aquí es el orden en la web.</p>
    </div>
  );
}
