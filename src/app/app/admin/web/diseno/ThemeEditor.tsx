"use client";
import { useState } from "react";
import { DEFAULT_THEME, derivedBrand, isHex, themeContrastChecks, type ThemeContent } from "@/lib/theme";
import { Field, MediaPicker, numText, numValue, SaveBar, useSectionEditor } from "../_shared/editor";

const COLORS: { key: keyof ThemeContent & string; label: string; help: string }[] = [
  { key: "brand", label: "Color principal", help: "Botones, titulares destacados, corazón del móvil. Para textos pequeños se usa automáticamente una versión más oscura con contraste suficiente." },
  { key: "brand_strong", label: "Principal oscuro", help: "Hover de algunos elementos." },
  { key: "brand_soft", label: "Principal suave", help: "Fondos de iconos y etiquetas." },
  { key: "accent", label: "Acento", help: "Detalles puntuales." },
  { key: "foreground", label: "Texto y oscuro", help: "Titulares, marco del móvil y banda oscura del final." },
  { key: "muted", label: "Texto secundario", help: "Párrafos y ayudas." },
  { key: "background", label: "Fondo de página", help: "Fondo general." },
  { key: "surface", label: "Fondo de tarjetas", help: "Tarjetas, header y footer." },
  { key: "border", label: "Bordes", help: "Líneas y separadores." },
];

export function ThemeEditor({ initial, hasDraft, version }: { initial: ThemeContent; hasDraft: boolean; version: string }) {
  const ed = useSectionEditor("public.theme", initial, { hasDraft, version, toPayload: (t) => ({ ...t, logo_url: t.logo_url ?? "", favicon_url: t.favicon_url ?? "" }) });
  const [busy, setBusy] = useState(0);
  const t = ed.value;
  const patch = (p: Partial<ThemeContent>) => ed.set((x) => ({ ...x, ...p }));
  const err = (text: string) => ed.setMsg({ ok: false, text });
  const track = (on: boolean) => setBusy((n) => n + (on ? 1 : -1));
  const valid = COLORS.every((c) => isHex(t[c.key]));
  const checks = valid ? themeContrastChecks(t) : [];
  const ink = valid ? derivedBrand(t) : null;

  const preview = valid
    ? ({
        "--background": t.background,
        "--surface": t.surface,
        "--foreground": t.foreground,
        "--muted": t.muted,
        "--border": t.border,
        "--brand": t.brand,
        "--brand-strong": t.brand_strong,
        "--brand-soft": t.brand_soft,
        "--brand-ink": ink?.brand_ink,
        "--brand-display": ink?.brand_display,
        "--accent": t.accent,
      } as React.CSSProperties)
    : undefined;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-6">
        <fieldset className="card">
          <legend className="font-semibold">Colores</legend>
          <p className="help mb-4">Haz clic en el cuadrado para elegir o escribe el código #rrggbb.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {COLORS.map((c) => {
              const v = String(t[c.key] ?? "");
              return (
                <div key={c.key} className="flex items-start gap-3">
                  <input type="color" value={isHex(v) ? v : "#000000"} onChange={(e) => patch({ [c.key]: e.target.value })} className="mt-6 h-10 w-12 cursor-pointer rounded-lg border border-border bg-transparent p-0.5" aria-label={`${c.label}: selector de color`} />
                  <Field className="flex-1" label={c.label} help={c.help}>
                    {(p) => <input {...p} className={`input font-mono text-xs ${isHex(v) ? "" : "border-danger"}`} aria-invalid={!isHex(v) || undefined} value={v} maxLength={7} onChange={(e) => patch({ [c.key]: e.target.value })} />}
                  </Field>
                </div>
              );
            })}
          </div>
          {checks.length > 0 && (
            <div className="mt-5">
              <p className="label">Contraste (WCAG AA)</p>
              <ul className="space-y-1 text-sm">
                {checks.map((c) => (
                  <li key={c.label} className={c.ratio >= c.min ? "text-ok" : "text-danger"}>
                    {c.ratio >= c.min ? "✓" : "✗"} {c.label}: {c.ratio.toFixed(1)}:1 <span className="text-muted">(mínimo {c.min}:1)</span>
                  </li>
                ))}
              </ul>
              <p className="help">Si algún contraste no llega al mínimo, al guardar te pediremos confirmación.</p>
            </div>
          )}
        </fieldset>

        <fieldset className="card">
          <legend className="font-semibold">Logo del header y footer</legend>
          <p className="help mb-3">Sin logo se muestra el nombre del sitio en texto. Mejor png con fondo transparente (no se admite svg).</p>
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex h-16 min-w-40 items-center justify-center rounded-xl border border-border bg-background px-4">
              {t.logo_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={t.logo_url} alt="" style={{ height: t.logo_height }} className="w-auto max-w-full object-contain" />
              ) : (
                <span className="font-display text-xl font-bold" style={{ color: t.foreground }}>{t.site_name.toLowerCase()}</span>
              )}
            </div>
            <MediaPicker label="Archivo del logo" folder="brand" value={t.logo_url} previewClass="hidden" emptyLabel="Subir logo" onChange={(url) => patch({ logo_url: url })} onError={err} onBusy={track} />
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Field label="Altura del logo en el header (px)">
              {(p) => <input {...p} type="number" min={16} max={80} className="input" value={numText(t.logo_height)} onChange={(e) => patch({ logo_height: numValue(e.target.value) })} />}
            </Field>
            <Field label="Nombre del sitio" help="Texto del logo si no hay imagen, texto alternativo del logo, copyright del footer y título de las páginas.">
              {(p) => <input {...p} className="input" maxLength={60} value={t.site_name} onChange={(e) => patch({ site_name: e.target.value })} />}
            </Field>
          </div>
        </fieldset>

        <fieldset className="card">
          <legend className="font-semibold">Favicon</legend>
          <p className="help mb-3">El icono de la pestaña del navegador: png cuadrado de 512×512 o ico. El icono de iPhone se genera solo con el color principal.</p>
          <MediaPicker label="Archivo del favicon" folder="brand" kind="icon" value={t.favicon_url} previewClass="h-8 w-8 rounded object-contain" emptyLabel="Subir favicon" onChange={(url) => patch({ favicon_url: url })} onError={err} onBusy={track} />
        </fieldset>

        <button type="button" className="btn-ghost text-xs" onClick={() => patch({ ...DEFAULT_THEME, logo_url: t.logo_url, favicon_url: t.favicon_url, site_name: t.site_name, logo_height: t.logo_height })}>
          Restaurar colores por defecto
        </button>
        <SaveBar ed={ed} previewPath="/" busy={busy > 0 || !valid} />
      </div>

      {/* Vista previa */}
      <aside className="lg:sticky lg:top-6 lg:self-start" aria-label="Vista previa del tema">
        <p className="label mb-2">Vista previa</p>
        <div style={preview} className="overflow-hidden rounded-2xl border">
          <div style={{ background: t.background, color: t.foreground, borderColor: t.border }} className="p-5">
            <div className="mb-5 flex items-center justify-between">
              {t.logo_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={t.logo_url} alt="" style={{ height: Math.min(t.logo_height || 24, 24) }} className="w-auto max-w-full object-contain" />
              ) : (
                <span className="font-display font-bold">{t.site_name.toLowerCase()}</span>
              )}
              <span className="rounded-full px-3 py-1 text-xs font-semibold text-white" style={{ background: ink?.brand_ink ?? t.brand }}>Registrarse</span>
            </div>
            <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: ink?.brand_ink ?? t.brand }}>Marketplace de creadores</p>
            <p className="font-display mt-1 text-2xl font-bold leading-tight">
              Tu sound en
              <br />
              <span style={{ color: ink?.brand_display ?? t.brand }}>cuentas reales</span>
            </p>
            <p className="mt-2 text-sm" style={{ color: t.muted }}>Artistas y sellos lanzan campañas con presupuesto cerrado.</p>
            <div className="mt-4 flex gap-2">
              <span className="rounded-full px-3 py-1.5 text-xs font-semibold" style={{ background: t.surface, color: t.foreground, boxShadow: "0 4px 12px rgba(0,0,0,.08)" }}>
                Empezar como creador <span className="ml-1 inline-block h-4 w-4 rounded-full align-middle" style={{ background: t.brand }} />
              </span>
              <span className="rounded-full px-3 py-1.5 text-xs font-semibold text-white" style={{ background: ink?.brand_ink ?? t.brand }}>Soy artista</span>
            </div>
            <div className="mt-5 rounded-xl border p-3 text-sm" style={{ background: t.surface, borderColor: t.border }}>
              <span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold" style={{ background: t.brand_soft, color: ink?.brand_ink ?? t.brand }}>1</span>
              Crea tu cuenta
              <p className="mt-1 text-xs" style={{ color: t.muted }}>Registro gratuito en pocos minutos.</p>
            </div>
            <div className="mt-3 rounded-xl p-3 text-xs text-white" style={{ background: t.foreground }}>
              Banda oscura del final
            </div>
            <span className="mt-3 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ background: t.accent, color: t.foreground }}>Acento</span>
          </div>
        </div>
        <p className="help mt-2">Para verlo en la web real, guarda un borrador y abre la vista previa.</p>
      </aside>
    </div>
  );
}
