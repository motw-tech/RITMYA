"use client";
import { useRef, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import type { ShowcaseCard, ShowcaseContent } from "@/lib/config";
import { deleteMediaFile } from "../_shared/media-actions";
import { saveShowcase } from "../_shared/portada-actions";

type Row = ShowcaseCard & { _id: string; _busy?: boolean };

const BUCKET = "media";
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
function mediaPath(name: string) {
  const stamp = new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);
  const rand = (globalThis.crypto?.randomUUID?.() ?? String(Date.now())).slice(0, 8);
  return `showcase/${stamp}-${rand}-${slug(name)}`;
}
const pathFromUrl = (url?: string) => {
  if (!url) return undefined;
  const m = url.match(/\/object\/public\/media\/(.+)$/);
  return m ? decodeURIComponent(m[1]) : undefined;
};

export function ShowcaseManager({ initial }: { initial: ShowcaseContent }) {
  const [enabled, setEnabled] = useState(initial.enabled);
  const [title, setTitle] = useState(initial.title);
  const [highlight, setHighlight] = useState(initial.highlight);
  const [subtitle, setSubtitle] = useState(initial.subtitle);
  const [extra, setExtra] = useState({
    rating: initial.rating ?? "",
    tagline: initial.tagline ?? "",
    primary_label: initial.primary_label ?? "",
    primary_href: initial.primary_href ?? "",
    secondary_label: initial.secondary_label ?? "",
    secondary_href: initial.secondary_href ?? "",
  });
  const ex = (k: keyof typeof extra) => ({ value: extra[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setExtra((x) => ({ ...x, [k]: e.target.value })) });
  const [rows, setRows] = useState<Row[]>(initial.cards.map((c, i) => ({ ...c, _id: `c${i}` })));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const counter = useRef(initial.cards.length);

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
  const add = () => setRows((xs) => [...xs, { _id: `c${++counter.current}`, name: "", role: "" }]);
  const remove = async (row: Row) => {
    for (const p of [pathFromUrl(row.image), pathFromUrl(row.avatar)]) if (p) await deleteMediaFile(p);
    setRows((xs) => xs.filter((r) => r._id !== row._id));
  };

  const upload = async (row: Row, file: File, kind: "image" | "avatar") => {
    if (!/^image\//.test(file.type)) return setMsg({ ok: false, text: "Sube una imagen (jpg, png, webp)." });
    if (file.size > 10 * 1024 * 1024) return setMsg({ ok: false, text: "Máximo 10 MB por imagen." });
    const supabase = createClient();
    const path = mediaPath(file.name || kind);
    update(row._id, { _busy: true });
    setMsg(null);
    const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false, cacheControl: "31536000" });
    if (error) {
      update(row._id, { _busy: false });
      return setMsg({ ok: false, text: `No se pudo subir: ${error.message}` });
    }
    const old = pathFromUrl(row[kind]);
    if (old) await deleteMediaFile(old);
    const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
    update(row._id, { [kind]: data.publicUrl, _busy: false });
  };

  const save = () =>
    start(async () => {
      const r = await saveShowcase({
        enabled,
        title,
        highlight,
        subtitle,
        ...extra,
        cards: rows.map((c) => ({ name: c.name, role: c.role, image: c.image ?? "", avatar: c.avatar ?? "" })),
      });
      setMsg(r.ok ? { ok: true, text: "Guardado. Ya se ve en la home." } : { ok: false, text: r.error ?? "Error" });
    });

  return (
    <div className="space-y-5">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        Mostrar esta sección en la home
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label">Titular, primera línea</label>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Viralizamos con los mejores" />
        </div>
        <div>
          <label className="label">Titular, segunda línea (en color)</label>
          <input className="input" value={highlight} onChange={(e) => setHighlight(e.target.value)} placeholder="artistas y creadores." />
        </div>
        <div className="sm:col-span-2">
          <label className="label">Frase pequeña</label>
          <input className="input" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} placeholder="Únete y empieza a ganar" />
        </div>
      </div>

      <div>
        <p className="label">Tarjetas del carrusel</p>
        <p className="help mb-3">Artistas, creadores, sellos o marcas con los que trabajas. Sin tarjetas, la home muestra cinco de ejemplo.</p>
        <div className="space-y-3">
          {rows.map((row, i) => (
            <div key={row._id} className="card grid gap-4 p-4 md:grid-cols-[180px_1fr]">
              <div>
                <div className="relative aspect-[360/260] w-full overflow-hidden rounded-xl bg-foreground">
                  {row.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={row.image} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-white/70">Sin imagen</div>
                  )}
                  {row.avatar && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={row.avatar} alt="" className="absolute left-2 top-2 h-9 w-9 rounded-full border-2 border-white object-cover" />
                  )}
                  {row._busy && <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-xs text-white">Subiendo…</div>}
                </div>
                <label className="btn-secondary mt-2 w-full cursor-pointer text-xs">
                  {row.image ? "Cambiar imagen" : "Subir imagen"}
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && upload(row, e.target.files[0], "image")} />
                </label>
                <label className="btn-ghost mt-1 w-full cursor-pointer text-xs">
                  {row.avatar ? "Cambiar avatar" : "Avatar (opcional)"}
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && upload(row, e.target.files[0], "avatar")} />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label">Nombre</label>
                  <input className="input" value={row.name} onChange={(e) => update(row._id, { name: e.target.value })} placeholder="Nombre del artista o creador" />
                </div>
                <div>
                  <label className="label">Tipo</label>
                  <input className="input" value={row.role} onChange={(e) => update(row._id, { role: e.target.value })} placeholder="Artista · Creador · Sello · Marca" />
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
        </div>
      </div>

      <div>
        <p className="label">Debajo del carrusel</p>
        <p className="help mb-3">Valoración (vacía = no se muestra), frase y botones. Con 4 o más tarjetas el carrusel va en dos filas en sentidos opuestos.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Valoración</label>
            <input className="input" {...ex("rating")} placeholder="4,7 · basado en 125 opiniones" />
          </div>
          <div>
            <label className="label">Frase</label>
            <input className="input" {...ex("tagline")} />
          </div>
          <div>
            <label className="label">Botón principal, texto</label>
            <input className="input" {...ex("primary_label")} />
          </div>
          <div>
            <label className="label">Botón principal, enlace</label>
            <input className="input" {...ex("primary_href")} />
          </div>
          <div>
            <label className="label">Botón secundario, texto (vacío = sin botón)</label>
            <input className="input" {...ex("secondary_label")} />
          </div>
          <div>
            <label className="label">Botón secundario, enlace</label>
            <input className="input" {...ex("secondary_href")} />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-secondary" onClick={add} disabled={rows.length >= 24}>+ Añadir tarjeta</button>
        <button type="button" className="btn-primary" onClick={save} disabled={pending || rows.some((r) => r._busy)}>
          {pending ? "Guardando…" : "Guardar presentación"}
        </button>
        {msg && <p className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
      </div>
      <p className="help">Imágenes en horizontal (aprox. 720×520 px) para que se vean bien en las tarjetas.</p>
    </div>
  );
}
