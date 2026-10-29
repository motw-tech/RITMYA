"use client";
import { useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import { DEFAULT_THEME, type ThemeContent } from "@/lib/theme";
import { deleteMediaFile } from "../_shared/media-actions";
import { saveTheme } from "./actions";

const COLORS: { key: keyof ThemeContent & string; label: string; help: string }[] = [
  { key: "brand", label: "Color principal", help: "Botones, titulares destacados, corazón del móvil." },
  { key: "brand_strong", label: "Principal oscuro", help: "Hover de algunos elementos." },
  { key: "brand_soft", label: "Principal suave", help: "Fondos de iconos y etiquetas." },
  { key: "accent", label: "Acento", help: "Detalles puntuales." },
  { key: "foreground", label: "Texto y oscuro", help: "Titulares, marco del móvil, banda de artistas." },
  { key: "muted", label: "Texto secundario", help: "Párrafos y ayudas." },
  { key: "background", label: "Fondo de página", help: "Fondo general." },
  { key: "surface", label: "Fondo de tarjetas", help: "Tarjetas, header y footer." },
  { key: "border", label: "Bordes", help: "Líneas y separadores." },
];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
function mediaPath(name: string) {
  const stamp = new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);
  const rand = (globalThis.crypto?.randomUUID?.() ?? String(Date.now())).slice(0, 8);
  return `brand/${stamp}-${rand}-${slug(name)}`;
}
const pathFromUrl = (url?: string) => {
  if (!url) return undefined;
  const m = url.match(/\/object\/public\/media\/(.+)$/);
  return m ? decodeURIComponent(m[1]) : undefined;
};
const isHex = (v: string) => /^#[0-9a-fA-F]{6}$/.test(v);

export function ThemeEditor({ initial }: { initial: ThemeContent }) {
  const [t, setT] = useState<ThemeContent>(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const patch = (p: Partial<ThemeContent>) => setT((x) => ({ ...x, ...p }));

  const upload = async (file: File, kind: "logo_url" | "favicon_url") => {
    const okType = kind === "favicon_url" ? /^image\/(png|x-icon|vnd\.microsoft\.icon|svg\+xml|jpeg|webp)$/ : /^image\//;
    if (!okType.test(file.type)) return setMsg({ ok: false, text: kind === "favicon_url" ? "El favicon debe ser png, ico o svg." : "Sube una imagen (png o svg, mejor con fondo transparente)." });
    if (file.size > 5 * 1024 * 1024) return setMsg({ ok: false, text: "Máximo 5 MB." });
    const supabase = createClient();
    const path = mediaPath(file.name || kind);
    setBusy(kind);
    setMsg(null);
    const { error } = await supabase.storage.from("media").upload(path, file, { contentType: file.type, upsert: false, cacheControl: "31536000" });
    setBusy(null);
    if (error) return setMsg({ ok: false, text: `No se pudo subir: ${error.message}` });
    const old = pathFromUrl(t[kind]);
    if (old) await deleteMediaFile(old);
    patch({ [kind]: supabase.storage.from("media").getPublicUrl(path).data.publicUrl });
  };
  const clear = async (kind: "logo_url" | "favicon_url") => {
    const old = pathFromUrl(t[kind]);
    if (old) await deleteMediaFile(old);
    patch({ [kind]: undefined });
  };

  const save = () =>
    start(async () => {
      const r = await saveTheme({ ...t, logo_url: t.logo_url ?? "", favicon_url: t.favicon_url ?? "" });
      setMsg(r.ok ? { ok: true, text: "Guardado. Recarga la web para verlo." } : { ok: false, text: r.error ?? "Error" });
    });

  const preview = {
    "--background": t.background,
    "--surface": t.surface,
    "--foreground": t.foreground,
    "--muted": t.muted,
    "--border": t.border,
    "--brand": t.brand,
    "--brand-strong": t.brand_strong,
    "--brand-soft": t.brand_soft,
    "--accent": t.accent,
  } as React.CSSProperties;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <div className="space-y-6">
        <div className="card">
          <p className="font-semibold">Colores</p>
          <p className="help mb-4">Haz clic en el cuadrado para elegir o escribe el código #rrggbb.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {COLORS.map((c) => {
              const v = String(t[c.key] ?? "");
              return (
                <div key={c.key} className="flex items-center gap-3">
                  <input type="color" value={isHex(v) ? v : "#000000"} onChange={(e) => patch({ [c.key]: e.target.value })} className="h-10 w-12 cursor-pointer rounded-lg border border-border bg-transparent p-0.5" aria-label={c.label} />
                  <div className="flex-1">
                    <label className="label">{c.label}</label>
                    <input className={`input font-mono text-xs ${isHex(v) ? "" : "border-danger"}`} value={v} onChange={(e) => patch({ [c.key]: e.target.value })} />
                    <p className="help">{c.help}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="card">
          <p className="font-semibold">Logo del header y footer</p>
          <p className="help mb-3">Sin logo se muestra el nombre en texto. Mejor png o svg con fondo transparente.</p>
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex h-16 min-w-40 items-center justify-center rounded-xl border border-border bg-background px-4">
              {t.logo_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={t.logo_url} alt="" style={{ height: t.logo_height }} className="w-auto" />
              ) : (
                <span className="font-display text-xl font-bold" style={{ color: t.foreground }}>{t.site_name.toLowerCase()}</span>
              )}
            </div>
            <label className="btn-secondary cursor-pointer text-xs">
              {busy === "logo_url" ? "Subiendo…" : t.logo_url ? "Cambiar logo" : "Subir logo"}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0], "logo_url")} />
            </label>
            {t.logo_url && <button type="button" className="btn-ghost text-xs text-danger" onClick={() => clear("logo_url")}>Quitar (volver al texto)</button>}
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Altura del logo en el header (px)</label>
              <input type="number" min={16} max={80} className="input" value={t.logo_height} onChange={(e) => patch({ logo_height: Number(e.target.value) })} />
            </div>
            <div>
              <label className="label">Nombre del sitio</label>
              <input className="input" value={t.site_name} onChange={(e) => patch({ site_name: e.target.value })} />
              <p className="help">Texto alternativo del logo.</p>
            </div>
          </div>
        </div>

        <div className="card">
          <p className="font-semibold">Favicon</p>
          <p className="help mb-3">El icono de la pestaña del navegador. png cuadrado de 512×512 (también vale ico o svg).</p>
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-border bg-background">
              {t.favicon_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={t.favicon_url} alt="" className="h-8 w-8 object-contain" />
              ) : (
                <span className="text-xs text-muted">—</span>
              )}
            </div>
            <label className="btn-secondary cursor-pointer text-xs">
              {busy === "favicon_url" ? "Subiendo…" : t.favicon_url ? "Cambiar favicon" : "Subir favicon"}
              <input type="file" accept="image/png,image/x-icon,image/vnd.microsoft.icon,image/svg+xml,image/jpeg,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0], "favicon_url")} />
            </label>
            {t.favicon_url && <button type="button" className="btn-ghost text-xs text-danger" onClick={() => clear("favicon_url")}>Quitar</button>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn-primary" onClick={save} disabled={pending || busy !== null}>
            {pending ? "Guardando…" : "Guardar diseño"}
          </button>
          <button type="button" className="btn-ghost text-xs" onClick={() => setT({ ...DEFAULT_THEME, logo_url: t.logo_url, favicon_url: t.favicon_url, site_name: t.site_name })}>
            Restaurar colores por defecto
          </button>
          {msg && <p className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
        </div>
      </div>

      {/* Vista previa */}
      <aside className="lg:sticky lg:top-6 lg:self-start">
        <p className="label mb-2">Vista previa</p>
        <div style={preview} className="overflow-hidden rounded-2xl border" >
          <div style={{ background: t.background, color: t.foreground, borderColor: t.border }} className="p-5">
            <div className="mb-5 flex items-center justify-between">
              {t.logo_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={t.logo_url} alt="" style={{ height: Math.min(t.logo_height, 24) }} className="w-auto" />
              ) : (
                <span className="font-display font-bold">{t.site_name.toLowerCase()}</span>
              )}
              <span className="rounded-full px-3 py-1 text-xs font-semibold text-white" style={{ background: t.brand }}>Empezar</span>
            </div>
            <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: t.brand }}>Marketplace de creadores</p>
            <p className="font-display mt-1 text-2xl font-bold leading-tight">
              Tu sound en
              <br />
              <span style={{ color: t.brand }}>cuentas reales</span>
            </p>
            <p className="mt-2 text-sm" style={{ color: t.muted }}>Artistas y sellos lanzan campañas con presupuesto cerrado.</p>
            <div className="mt-4 flex gap-2">
              <span className="rounded-full px-3 py-1.5 text-xs font-semibold" style={{ background: t.surface, color: t.foreground, boxShadow: "0 4px 12px rgba(0,0,0,.08)" }}>
                Empezar como creador <span className="ml-1 inline-block h-4 w-4 rounded-full align-middle" style={{ background: t.brand }} />
              </span>
              <span className="rounded-full px-3 py-1.5 text-xs font-semibold text-white" style={{ background: t.brand }}>Promocionar</span>
            </div>
            <div className="mt-5 rounded-xl border p-3 text-sm" style={{ background: t.surface, borderColor: t.border }}>
              <span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold" style={{ background: t.brand_soft, color: t.brand }}>1</span>
              Crea tu cuenta
              <p className="mt-1 text-xs" style={{ color: t.muted }}>Registro gratuito en menos de 5 minutos.</p>
            </div>
            <span className="mt-3 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ background: t.accent, color: t.foreground }}>Acento</span>
          </div>
        </div>
      </aside>
    </div>
  );
}
