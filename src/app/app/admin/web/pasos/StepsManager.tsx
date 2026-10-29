"use client";
import { useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import type { StepItem, StepsContent, StepVisual } from "@/lib/config";
import { deleteMediaFile } from "../_shared/media-actions";
import { saveSteps } from "../_shared/portada-actions";

const VISUALS: { value: StepVisual; label: string }[] = [
  { value: "clock", label: "Reloj (rapidez)" },
  { value: "earnings", label: "Slider de ganancias según views" },
  { value: "payment", label: "Móvil con notificación de pago" },
  { value: "image", label: "Imagen propia" },
  { value: "none", label: "Sin ilustración" },
];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
function mediaPath(name: string) {
  const stamp = new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);
  const rand = (globalThis.crypto?.randomUUID?.() ?? String(Date.now())).slice(0, 8);
  return `steps/${stamp}-${rand}-${slug(name)}`;
}
const pathFromUrl = (url?: string) => {
  if (!url) return undefined;
  const m = url.match(/\/object\/public\/media\/(.+)$/);
  return m ? decodeURIComponent(m[1]) : undefined;
};

export function StepsManager({ initial }: { initial: StepsContent }) {
  const [c, setC] = useState<StepsContent>(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const patch = (p: Partial<StepsContent>) => setC((x) => ({ ...x, ...p }));
  const patchStep = (i: number, p: Partial<StepItem>) => setC((x) => ({ ...x, steps: x.steps.map((s, k) => (k === i ? { ...s, ...p } : s)) }));
  const moveStep = (i: number, dir: -1 | 1) =>
    setC((x) => {
      const j = i + dir;
      if (j < 0 || j >= x.steps.length) return x;
      const steps = [...x.steps];
      [steps[i], steps[j]] = [steps[j], steps[i]];
      return { ...x, steps };
    });
  const removeStep = async (i: number) => {
    const p = pathFromUrl(c.steps[i].image);
    if (p) await deleteMediaFile(p);
    setC((x) => ({ ...x, steps: x.steps.filter((_, k) => k !== i) }));
  };
  const addStep = () => setC((x) => ({ ...x, steps: [...x.steps, { title: "", text: "", visual: "none" }] }));

  const upload = async (file: File, key: string, oldUrl: string | undefined, apply: (url: string) => void) => {
    if (!/^image\//.test(file.type)) return setMsg({ ok: false, text: "Sube una imagen (jpg, png, webp)." });
    if (file.size > 10 * 1024 * 1024) return setMsg({ ok: false, text: "Máximo 10 MB por imagen." });
    const supabase = createClient();
    const path = mediaPath(file.name || key);
    setBusy(key);
    setMsg(null);
    const { error } = await supabase.storage.from("media").upload(path, file, { contentType: file.type, upsert: false, cacheControl: "31536000" });
    setBusy(null);
    if (error) return setMsg({ ok: false, text: `No se pudo subir: ${error.message}` });
    const old = pathFromUrl(oldUrl);
    if (old) await deleteMediaFile(old);
    apply(supabase.storage.from("media").getPublicUrl(path).data.publicUrl);
  };

  const save = () =>
    start(async () => {
      const r = await saveSteps({
        ...c,
        steps: c.steps.map((s) => ({ ...s, image: s.image ?? "" })),
        earnings: { ...c.earnings, creator_avatar: c.earnings.creator_avatar ?? "" },
        payment: { ...c.payment, messages: (c.payment.messages ?? []).map((m) => m.trim()).filter(Boolean) },
      });
      setMsg(r.ok ? { ok: true, text: "Guardado. Ya se ve en la home." } : { ok: false, text: r.error ?? "Error" });
    });

  return (
    <div className="space-y-6">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={c.enabled} onChange={(e) => patch({ enabled: e.target.checked })} />
        Mostrar esta sección en la home
      </label>

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className="label">Texto pequeño (con icono)</label>
          <input className="input" value={c.eyebrow} onChange={(e) => patch({ eyebrow: e.target.value })} placeholder="¿Cómo funciona?" />
        </div>
        <div>
          <label className="label">Titular, primera línea</label>
          <input className="input" value={c.title} onChange={(e) => patch({ title: e.target.value })} placeholder="Empieza a ganar" />
        </div>
        <div>
          <label className="label">Titular, segunda línea (en color)</label>
          <input className="input" value={c.highlight} onChange={(e) => patch({ highlight: e.target.value })} placeholder="en solo 3 pasos" />
        </div>
      </div>

      <div>
        <p className="label">Pasos (1 a 4)</p>
        <div className="mt-2 space-y-3">
          {c.steps.map((s, i) => (
            <div key={i} className="card grid gap-3 p-4 sm:grid-cols-2">
              <div>
                <label className="label">Título del paso {i + 1}</label>
                <input className="input" value={s.title} onChange={(e) => patchStep(i, { title: e.target.value })} />
              </div>
              <div>
                <label className="label">Ilustración</label>
                <select className="input" value={s.visual} onChange={(e) => patchStep(i, { visual: e.target.value as StepVisual })}>
                  {VISUALS.map((v) => (
                    <option key={v.value} value={v.value}>{v.label}</option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="label">Texto</label>
                <textarea className="input min-h-16" value={s.text} onChange={(e) => patchStep(i, { text: e.target.value })} />
              </div>
              {s.visual === "image" && (
                <div className="flex items-center gap-3 sm:col-span-2">
                  {s.image && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={s.image} alt="" className="h-16 w-24 rounded-lg object-cover" />
                  )}
                  <label className="btn-secondary cursor-pointer text-xs">
                    {busy === `step${i}` ? "Subiendo…" : s.image ? "Cambiar imagen" : "Subir imagen"}
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0], `step${i}`, s.image, (url) => patchStep(i, { image: url }))} />
                  </label>
                  <span className="help">Se coloca abajo de la tarjeta; mejor con fondo transparente (png).</span>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                <button type="button" className="btn-ghost text-xs" onClick={() => moveStep(i, -1)} disabled={i === 0}>↑ Subir</button>
                <button type="button" className="btn-ghost text-xs" onClick={() => moveStep(i, 1)} disabled={i === c.steps.length - 1}>↓ Bajar</button>
                <button type="button" className="btn-ghost text-xs text-danger" onClick={() => removeStep(i)} disabled={c.steps.length <= 1}>Quitar</button>
              </div>
            </div>
          ))}
        </div>
        <button type="button" className="btn-secondary mt-3 text-xs" onClick={addStep} disabled={c.steps.length >= 4}>+ Añadir paso</button>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="card p-4">
          <p className="font-semibold">Slider de ganancias</p>
          <p className="help mb-3">Ilustración interactiva: el visitante mueve sus views medias y ve su precio fijo por vídeo (views/1.000 × CPM, redondeado a 5 €, entre mínimo y máximo). El artista paga ese precio, no las views.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label">Nombre del creador de ejemplo</label>
              <input className="input" value={c.earnings.creator_name} onChange={(e) => patch({ earnings: { ...c.earnings, creator_name: e.target.value } })} />
            </div>
            <div className="flex items-center gap-3 sm:col-span-2">
              {c.earnings.creator_avatar && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.earnings.creator_avatar} alt="" className="h-14 w-20 rounded-lg object-cover" />
              )}
              <label className="btn-secondary cursor-pointer text-xs">
                {busy === "avatar" ? "Subiendo…" : c.earnings.creator_avatar ? "Cambiar foto" : "Foto del creador (opcional)"}
                <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0], "avatar", c.earnings.creator_avatar, (url) => patch({ earnings: { ...c.earnings, creator_avatar: url } }))} />
              </label>
            </div>
            <div>
              <label className="label">Tope de views del slider</label>
              <input type="number" className="input" value={c.earnings.max_views} onChange={(e) => patch({ earnings: { ...c.earnings, max_views: Number(e.target.value) } })} />
            </div>
            <div>
              <label className="label">Views iniciales</label>
              <input type="number" className="input" value={c.earnings.start_views} onChange={(e) => patch({ earnings: { ...c.earnings, start_views: Number(e.target.value) } })} />
            </div>
            <div>
              <label className="label">CPM de orientación (€ por 1.000 views)</label>
              <input type="number" step="0.5" className="input" value={c.earnings.cpm_eur} onChange={(e) => patch({ earnings: { ...c.earnings, cpm_eur: Number(e.target.value) } })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Precio mínimo (€)</label>
                <input type="number" className="input" value={c.earnings.min_eur} onChange={(e) => patch({ earnings: { ...c.earnings, min_eur: Number(e.target.value) } })} />
              </div>
              <div>
                <label className="label">Máximo (€)</label>
                <input type="number" className="input" value={c.earnings.max_eur} onChange={(e) => patch({ earnings: { ...c.earnings, max_eur: Number(e.target.value) } })} />
              </div>
            </div>
            <div className="sm:col-span-2">
              <label className="label">Frase bajo el precio</label>
              <input className="input" value={c.earnings.note} onChange={(e) => patch({ earnings: { ...c.earnings, note: e.target.value } })} />
            </div>
          </div>
        </div>
        <div className="card p-4">
          <p className="font-semibold">Notificación de pago</p>
          <p className="help mb-3">Las notificaciones que entran y salen en el móvil del paso de cobro.</p>
          <div className="grid gap-3">
            <div>
              <label className="label">Nombre de la app</label>
              <input className="input" value={c.payment.app_name} onChange={(e) => patch({ payment: { ...c.payment, app_name: e.target.value } })} />
            </div>
            <div>
              <label className="label">Mensajes (uno por línea; se van alternando)</label>
              <textarea className="input min-h-28" value={(c.payment.messages ?? []).join("\n")} onChange={(e) => patch({ payment: { ...c.payment, messages: e.target.value.split("\n") } })} />
              <p className="help">Pon importes variados: pequeños (200–300 €), medios (600–900 €) y grandes.</p>
            </div>
            <div>
              <label className="label">Hora</label>
              <input className="input" value={c.payment.time} onChange={(e) => patch({ payment: { ...c.payment, time: e.target.value } })} placeholder="Hace 1 min" />
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label">Botón final, texto</label>
          <input className="input" value={c.cta_label} onChange={(e) => patch({ cta_label: e.target.value })} />
          <p className="help">Vacío = sin botón.</p>
        </div>
        <div>
          <label className="label">Botón final, enlace</label>
          <input className="input" value={c.cta_href} onChange={(e) => patch({ cta_href: e.target.value })} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" onClick={save} disabled={pending || busy !== null}>
          {pending ? "Guardando…" : "Guardar pasos"}
        </button>
        {msg && <p className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
      </div>
    </div>
  );
}
