"use client";
import { useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import type { StoriesContent, StoryCard } from "@/lib/config";
import { deleteMediaFile } from "../_shared/media-actions";
import { saveStories } from "../_shared/portada-actions";

const STAT_LABELS = ["Creadores", "Vídeos", "Views a 30 días", "CPM real"];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
function mediaPath(name: string) {
  const stamp = new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);
  const rand = (globalThis.crypto?.randomUUID?.() ?? String(Date.now())).slice(0, 8);
  return `stories/${stamp}-${rand}-${slug(name)}`;
}
const pathFromUrl = (url?: string) => {
  if (!url) return undefined;
  const m = url.match(/\/object\/public\/media\/(.+)$/);
  return m ? decodeURIComponent(m[1]) : undefined;
};

const emptyResult = (): StoryCard => ({ kind: "result", title: "", subtitle: "", stats: STAT_LABELS.map((label) => ({ label, value: "" })) });
const emptyReview = (): StoryCard => ({ kind: "review", title: "", subtitle: "", quote: "" });

export function StoriesManager({ initial }: { initial: StoriesContent }) {
  const [c, setC] = useState<StoriesContent>(initial);
  const [busy, setBusy] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const patch = (p: Partial<StoriesContent>) => setC((x) => ({ ...x, ...p }));
  const patchCard = (i: number, p: Partial<StoryCard>) => setC((x) => ({ ...x, cards: x.cards.map((k, j) => (j === i ? { ...k, ...p } : k)) }));
  const move = (i: number, d: -1 | 1) =>
    setC((x) => {
      const j = i + d;
      if (j < 0 || j >= x.cards.length) return x;
      const cards = [...x.cards];
      [cards[i], cards[j]] = [cards[j], cards[i]];
      return { ...x, cards };
    });
  const remove = async (i: number) => {
    const p = pathFromUrl(c.cards[i].image);
    if (p) await deleteMediaFile(p);
    setC((x) => ({ ...x, cards: x.cards.filter((_, j) => j !== i) }));
  };

  const upload = async (i: number, file: File) => {
    if (!/^image\//.test(file.type)) return setMsg({ ok: false, text: "Sube una imagen (jpg, png, webp)." });
    if (file.size > 10 * 1024 * 1024) return setMsg({ ok: false, text: "Máximo 10 MB." });
    const supabase = createClient();
    const path = mediaPath(file.name || "story");
    setBusy(i);
    setMsg(null);
    const { error } = await supabase.storage.from("media").upload(path, file, { contentType: file.type, upsert: false, cacheControl: "31536000" });
    setBusy(null);
    if (error) return setMsg({ ok: false, text: `No se pudo subir: ${error.message}` });
    const old = pathFromUrl(c.cards[i].image);
    if (old) await deleteMediaFile(old);
    patchCard(i, { image: supabase.storage.from("media").getPublicUrl(path).data.publicUrl });
  };

  const save = () =>
    start(async () => {
      const r = await saveStories({
        ...c,
        cards: c.cards.map((k) => ({
          kind: k.kind,
          image: k.image ?? "",
          title: k.title,
          subtitle: k.subtitle,
          quote: k.kind === "review" ? (k.quote ?? "") : "",
          stats: k.kind === "result" ? (k.stats ?? []).filter((s) => s.value.trim()) : [],
        })),
      });
      setMsg(r.ok ? { ok: true, text: "Guardado. Ya se ve en la home." } : { ok: false, text: r.error ?? "Error" });
    });

  return (
    <div className="space-y-5">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={c.enabled} onChange={(e) => patch({ enabled: e.target.checked })} />
        Mostrar esta sección en la home
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label">Titular, primera línea</label>
          <input className="input" value={c.title} onChange={(e) => patch({ title: e.target.value })} />
        </div>
        <div>
          <label className="label">Titular, segunda línea (en color)</label>
          <input className="input" value={c.highlight} onChange={(e) => patch({ highlight: e.target.value })} />
        </div>
        <div>
          <label className="label">Frase pequeña</label>
          <input className="input" value={c.subtitle} onChange={(e) => patch({ subtitle: e.target.value })} />
        </div>
        <div>
          <label className="label">Pasa sola cada (ms)</label>
          <input type="number" min={0} max={30000} step={500} className="input" value={c.autoplay_ms} onChange={(e) => patch({ autoplay_ms: Number(e.target.value) })} />
          <p className="help">0 (recomendado) = quieto; solo se mueve arrastrando, con las flechas o al hacer clic en una tarjeta lateral. Por ejemplo 6000 = pasa sola cada 6 s.</p>
        </div>
      </div>

      <div>
        <p className="label">Tarjetas</p>
        <p className="help mb-3">Dos tipos: <strong>Campaña</strong> (portada de la canción + resultados) y <strong>Reseña</strong> (foto del creador + su frase). Puedes mezclarlas. Sin tarjetas, la home muestra cinco de ejemplo.</p>
        <div className="space-y-3">
          {c.cards.map((k, i) => (
            <div key={i} className="card grid gap-4 p-4 md:grid-cols-[150px_1fr]">
              <div>
                <div className="relative aspect-[1/1.42] w-full overflow-hidden rounded-xl bg-foreground">
                  {k.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={k.image} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-white/70">Sin imagen</div>
                  )}
                  {busy === i && <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-xs text-white">Subiendo…</div>}
                </div>
                <label className="btn-secondary mt-2 w-full cursor-pointer text-xs">
                  {k.image ? "Cambiar imagen" : k.kind === "result" ? "Subir portada" : "Subir foto"}
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && upload(i, e.target.files[0])} />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label">Tipo</label>
                  <select className="input" value={k.kind} onChange={(e) => patchCard(i, e.target.value === "result" ? { kind: "result", stats: k.stats?.length ? k.stats : emptyResult().stats } : { kind: "review" })}>
                    <option value="result">Campaña (resultados)</option>
                    <option value="review">Reseña de creador</option>
                  </select>
                </div>
                <div>
                  <label className="label">{k.kind === "result" ? "Artista" : "Nombre del creador"}</label>
                  <input className="input" value={k.title} onChange={(e) => patchCard(i, { title: e.target.value })} />
                </div>
                <div className="sm:col-span-2">
                  <label className="label">{k.kind === "result" ? "Canción / campaña" : "Quién es (p. ej. “Creadora · 120K views de media”)"}</label>
                  <input className="input" value={k.subtitle} onChange={(e) => patchCard(i, { subtitle: e.target.value })} />
                </div>
                {k.kind === "review" ? (
                  <div className="sm:col-span-2">
                    <label className="label">Frase</label>
                    <textarea className="input min-h-20" value={k.quote ?? ""} onChange={(e) => patchCard(i, { quote: e.target.value })} />
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3 sm:col-span-2 sm:grid-cols-4">
                    {(k.stats ?? []).map((s, j) => (
                      <div key={j}>
                        <input className="input mb-1 text-xs" value={s.label} onChange={(e) => patchCard(i, { stats: (k.stats ?? []).map((t, q) => (q === j ? { ...t, label: e.target.value } : t)) })} placeholder="Etiqueta" />
                        <input className="input" value={s.value} onChange={(e) => patchCard(i, { stats: (k.stats ?? []).map((t, q) => (q === j ? { ...t, value: e.target.value } : t)) })} placeholder="Valor" />
                      </div>
                    ))}
                    <p className="help col-span-2 sm:col-span-4">Escribe los valores como quieres que se vean (“1,8M”, “4,2 €”). Las casillas vacías no se muestran.</p>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                  <button type="button" className="btn-ghost text-xs" onClick={() => move(i, -1)} disabled={i === 0}>↑ Subir</button>
                  <button type="button" className="btn-ghost text-xs" onClick={() => move(i, 1)} disabled={i === c.cards.length - 1}>↓ Bajar</button>
                  <button type="button" className="btn-ghost text-xs text-danger" onClick={() => remove(i)}>Quitar</button>
                  <span className="ml-auto text-xs text-muted">Posición {i + 1}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="btn-secondary text-xs" onClick={() => patch({ cards: [...c.cards, emptyResult()] })} disabled={c.cards.length >= 16}>+ Añadir campaña</button>
          <button type="button" className="btn-secondary text-xs" onClick={() => patch({ cards: [...c.cards, emptyReview()] })} disabled={c.cards.length >= 16}>+ Añadir reseña</button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" onClick={save} disabled={pending || busy !== null}>
          {pending ? "Guardando…" : "Guardar historias"}
        </button>
        {msg && <p className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
      </div>
      <p className="help">Imágenes en vertical (aprox. 720×1020 px): portada de la canción para las campañas, foto del creador para las reseñas.</p>
    </div>
  );
}
