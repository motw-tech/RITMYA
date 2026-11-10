"use client";
import { useEffect, useRef, useState } from "react";

/** Forma de la portada en toda la plataforma (tarjetas y ficha): 16:10. */
export const COVER_ASPECT = 16 / 10;
/** Tamaño de la imagen recortada que se sube: nítida en pantallas retina sin pesar demasiado. */
const OUT_W = 1600;

/**
 * Paso previo a subir la portada (10/11/2026): vista previa con la forma real de la portada; se arrastra la imagen
 * para elegir qué parte se ve y se acerca con el zoom. «Usar esta parte» devuelve un JPEG de 1600×1000.
 */
export function CoverCropper({ file, onCancel, onDone }: { file: File; onCancel: () => void; onDone: (cropped: File) => void }) {
  const frame = useRef<HTMLDivElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  // Centro visible de la imagen, en fracción (0–1) de su ancho y alto.
  const [center, setCenter] = useState({ x: 0.5, y: 0.5 });
  const [frameW, setFrameW] = useState(0);
  const drag = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    const i = new Image();
    i.onload = () => { setImg(i); setSrc(url); };
    i.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setFrameW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Escala con la que la imagen cubre el marco (zoom 1) y tamaño mostrado.
  const frameH = frameW / COVER_ASPECT;
  const cover = img ? Math.max(frameW / img.naturalWidth, frameH / img.naturalHeight) : 1;
  const scale = cover * zoom;
  const dispW = img ? img.naturalWidth * scale : 0;
  const dispH = img ? img.naturalHeight * scale : 0;
  // El centro no puede dejar huecos: se limita a la mitad visible.
  const clamp = (c: { x: number; y: number }) => {
    if (!dispW || !dispH) return c;
    const hx = frameW / 2 / dispW;
    const hy = frameH / 2 / dispH;
    return { x: Math.min(1 - hx, Math.max(hx, c.x)), y: Math.min(1 - hy, Math.max(hy, c.y)) };
  };
  const c = clamp(center);
  const left = frameW / 2 - c.x * dispW;
  const top = frameH / 2 - c.y * dispH;
  // Aviso de poca resolución: la parte elegida tiene menos píxeles que la mitad de la salida.
  const sourceW = img ? frameW / scale : 0;
  const lowRes = !!img && sourceW > 0 && sourceW < OUT_W / 2;

  function onPointerDown(e: React.PointerEvent) {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, cx: c.x, cy: c.y };
  }
  function onPointerMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d || !dispW) return;
    setCenter(clamp({ x: d.cx - (e.clientX - d.x) / dispW, y: d.cy - (e.clientY - d.y) / dispH }));
  }

  async function confirm() {
    if (!img || !frameW) return;
    setBusy(true);
    const sw = frameW / scale;
    const sh = frameH / scale;
    const sx = c.x * img.naturalWidth - sw / 2;
    const sy = c.y * img.naturalHeight - sh / 2;
    // No se agranda por encima del original: si la parte elegida es pequeña, se sube a su tamaño real.
    const w = Math.min(OUT_W, Math.round(sw));
    const h = Math.round(w / COVER_ASPECT);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) { setBusy(false); return; }
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
    canvas.toBlob((blob) => {
      setBusy(false);
      if (!blob) return;
      const name = file.name.replace(/\.[a-z0-9]+$/i, "") + ".jpg";
      onDone(new File([blob], name, { type: "image/jpeg" }));
    }, "image/jpeg", 0.9);
  }

  return (
    <div className="space-y-3 rounded-xl border border-current/15 p-3">
      <p className="text-sm font-medium">Elige qué parte se ve</p>
      <div
        ref={frame}
        className="relative w-full cursor-grab touch-none select-none overflow-hidden rounded-lg bg-black active:cursor-grabbing"
        style={{ aspectRatio: `${COVER_ASPECT}`, }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
      >
        {src && img && frameW > 0 && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" draggable={false} className="pointer-events-none absolute max-w-none" style={{ width: dispW, height: dispH, left, top }} />
        )}
      </div>
      <label className="flex items-center gap-3 text-xs">
        <span className="shrink-0">Zoom</span>
        <input type="range" min={1} max={3} step={0.01} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="w-full accent-[var(--color-brand,#ff5a36)]" aria-label="Zoom de la portada" />
      </label>
      <p className="help">Arrastra la imagen para encuadrarla. Así se verá en las tarjetas y en la ficha de la campaña.</p>
      {lowRes && <p className="help text-warn">La imagen es pequeña para esta parte: puede verse algo borrosa. Mejor una de al menos {OUT_W} px de ancho.</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary text-sm" disabled={!img || busy} onClick={confirm}>{busy ? "Preparando…" : "Usar esta parte"}</button>
        <button type="button" className="btn-secondary text-sm" disabled={busy} onClick={onCancel}>Cancelar</button>
      </div>
    </div>
  );
}
