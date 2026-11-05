"use client";
import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import type { MediaFolder } from "@/lib/site-content";
import { discardDraft, saveSection, type SaveResult } from "./actions";
import type { SectionKey } from "./sections";
import { ACCEPT, uploadMedia } from "./upload";
import type { UploadKind } from "./actions";

/* ---------- Campos con etiqueta asociada ---------- */

export interface FieldProps {
  id: string;
  "aria-describedby"?: string;
}

/** Etiqueta + campo + ayuda asociados (htmlFor/id/aria-describedby) para lectores de pantalla. */
export function Field({ label, help, className = "", children }: { label: ReactNode; help?: ReactNode; className?: string; children: (p: FieldProps) => ReactNode }) {
  const id = useId();
  const helpId = help ? `${id}-ayuda` : undefined;
  return (
    <div className={className}>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      {children({ id, "aria-describedby": helpId })}
      {help && (
        <p id={helpId} className="help">
          {help}
        </p>
      )}
    </div>
  );
}

/** Contador de caracteres para textos con límite recomendado. */
export function Counter({ value, max, recommended }: { value: string; max: number; recommended?: number }) {
  const n = value.length;
  const over = recommended != null && n > recommended;
  return (
    <span className={`ml-2 text-xs ${n > max ? "text-danger" : over ? "text-warn" : "text-muted"}`}>
      {n}/{recommended ?? max}
      {over ? " (largo)" : ""}
    </span>
  );
}

/* ---------- Aviso de cambios sin guardar ---------- */

/** Pide confirmación al cerrar la pestaña o al salir por un enlace interno si hay cambios sin guardar. */
export function useUnsavedGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || e.defaultPrevented || e.metaKey || e.ctrlKey) return;
      if (a.href === window.location.href) return;
      if (!window.confirm("Tienes cambios sin guardar. ¿Salir sin guardarlos?")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);
}

/* ---------- Estado de una sección del editor ---------- */

type Msg = { ok: boolean; text: string; issues?: string[] } | null;

/**
 * Estado común de cada editor: valor, cambios pendientes, guardar como borrador o publicar, descartar el borrador.
 * El mensaje de "guardado" desaparece en cuanto se vuelve a editar. `version` es la de la sección al abrir el editor
 * (getDraftKeys().version): si otra persona guarda entretanto, el guardado se rechaza en vez de pisarla (#364).
 */
export function useSectionEditor<T>(key: SectionKey, initial: T, opts: { hasDraft?: boolean; version: string; toPayload?: (v: T) => unknown }) {
  const [value, setValue] = useState<T>(initial);
  const [version, setVersion] = useState(opts.version);
  const [baseline, setBaseline] = useState(() => JSON.stringify(initial));
  const [msg, setMsg] = useState<Msg>(null);
  const [hasDraft, setHasDraft] = useState(!!opts.hasDraft);
  const [pending, start] = useTransition();
  const dirty = JSON.stringify(value) !== baseline;
  useUnsavedGuard(dirty);

  const set = (next: T | ((v: T) => T)) => {
    setMsg(null);
    setValue(next);
  };
  const payload = () => (opts.toPayload ? opts.toPayload(value) : value);

  const save = (mode: "draft" | "publish") =>
    start(async () => {
      let r: SaveResult = await saveSection(key, payload(), mode, { version });
      if (!r.ok && r.needsConfirm && window.confirm(r.error ?? "¿Guardar igualmente?")) r = await saveSection(key, payload(), mode, { version, confirmLowContrast: true });
      if (r.ok) {
        if (r.version) setVersion(r.version);
        setBaseline(JSON.stringify(value));
        setHasDraft(mode === "draft");
        setMsg({ ok: true, text: mode === "draft" ? "Borrador guardado. Solo se ve en la vista previa." : "Publicado. Ya se ve en la web." });
      } else if (!r.needsConfirm) {
        setMsg({ ok: false, text: r.error ?? "No se pudo guardar", issues: r.issues });
      }
    });

  const discard = () =>
    start(async () => {
      if (!window.confirm("¿Descartar el borrador? Volverás a ver lo publicado.")) return;
      const r = await discardDraft(key, version);
      if (r.ok) window.location.reload();
      else setMsg({ ok: false, text: r.error ?? "No se pudo descartar" });
    });

  return { value, set, dirty, msg, setMsg, hasDraft, pending, save, discard };
}

/** Lo que necesita la botonera de guardado (independiente del tipo del valor). */
export interface SaveBarState {
  save: (mode: "draft" | "publish") => void;
  discard: () => void;
  pending: boolean;
  hasDraft: boolean;
  dirty: boolean;
  msg: Msg;
}

/**
 * Botonera de guardado: Publicar, Guardar borrador, vista previa del borrador en la web real, descartar,
 * indicador de cambios sin guardar y errores por campo (anunciados a lectores de pantalla).
 */
export function SaveBar({ ed, previewPath = "/", busy = false, publishLabel = "Publicar" }: { ed: SaveBarState; previewPath?: string; busy?: boolean; publishLabel?: string }) {
  return (
    <div className="sticky bottom-0 z-10 -mx-1 mt-6 border-t border-border bg-background/95 px-1 py-3 backdrop-blur">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" onClick={() => ed.save("publish")} disabled={ed.pending || busy}>
          {ed.pending ? "Guardando…" : publishLabel}
        </button>
        <button type="button" className="btn-secondary" onClick={() => ed.save("draft")} disabled={ed.pending || busy}>
          Guardar borrador
        </button>
        {ed.hasDraft && (
          <>
            <a className="btn-ghost text-sm" href={`/api/vista-previa?ruta=${encodeURIComponent(previewPath)}`} target="_blank" rel="noopener">
              Vista previa del borrador ↗
            </a>
            <button type="button" className="btn-ghost text-sm text-danger" onClick={ed.discard} disabled={ed.pending}>
              Descartar borrador
            </button>
          </>
        )}
        {/* Sale antes de la vista previa: con la cookie de Draft Mode se verían los borradores, no lo publicado. */}
        <a className="btn-ghost text-sm" href={`/api/vista-previa?salir=1&ruta=${encodeURIComponent(previewPath)}`} target="_blank" rel="noopener">
          Ver publicado ↗
        </a>
        {ed.dirty && <span className="text-xs font-medium text-warn">Cambios sin guardar</span>}
      </div>
      <div aria-live="polite">
        {ed.msg && (
          <div className={`mt-2 text-sm ${ed.msg.ok ? "text-ok" : "text-danger"}`} role={ed.msg.ok ? "status" : "alert"}>
            {ed.msg.text}
            {ed.msg.issues && (
              <ul className="mt-1 list-disc pl-5">
                {ed.msg.issues.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      {ed.hasDraft && !ed.msg && <p className="mt-1 text-xs text-muted">Hay un borrador sin publicar: es lo que estás editando.</p>}
    </div>
  );
}

/* ---------- Archivo (imagen, icono o vídeo) ---------- */

/**
 * Selector de archivo del bucket media: sube al elegir, enseña la miniatura y permite quitarlo.
 * Quitar o cambiar no borra nada todavía: el archivo antiguo se elimina al guardar si ya no se usa.
 */
export function MediaPicker({
  label,
  value,
  onChange,
  folder,
  kind = "image",
  onError,
  onBusy,
  previewClass = "h-16 w-24 rounded-lg object-cover",
  help,
  emptyLabel = "Subir",
}: {
  label: string;
  value?: string;
  onChange: (url: string | undefined, file?: File) => void;
  folder: MediaFolder;
  kind?: UploadKind;
  onError: (msg: string) => void;
  onBusy?: (busy: boolean) => void;
  previewClass?: string;
  help?: string;
  emptyLabel?: string;
}) {
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const pick = async (file: File) => {
    setBusy(true);
    onBusy?.(true);
    const r = await uploadMedia(file, folder, kind);
    setBusy(false);
    onBusy?.(false);
    if (input.current) input.current.value = "";
    if (!r.ok) return onError(r.error);
    onChange(r.url, file);
  };
  return (
    <div>
      <p className="label" id={`${id}-l`}>
        {label}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {value &&
          (kind === "video" ? (
            <video src={value} className={previewClass} muted playsInline preload="metadata" aria-hidden />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={value} alt="" className={previewClass} />
          ))}
        <label className="btn-secondary cursor-pointer text-xs" htmlFor={id}>
          {busy ? "Subiendo…" : value ? "Cambiar" : emptyLabel}
        </label>
        <input ref={input} id={id} type="file" accept={ACCEPT[kind].accept} className="sr-only" aria-labelledby={`${id}-l`} disabled={busy} onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} />
        {value && (
          <button type="button" className="btn-ghost text-xs text-danger" onClick={() => onChange(undefined)}>
            Quitar
          </button>
        )}
      </div>
      <p className="help">{help ? `${help} ` : ""}Formato: {ACCEPT[kind].label}.</p>
    </div>
  );
}

/* ---------- Listas: subir, bajar, quitar ---------- */

export function RowTools({ i, n, onMove, onRemove, removeDisabled }: { i: number; n: number; onMove: (d: -1 | 1) => void; onRemove: () => void; removeDisabled?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
      <button type="button" className="btn-ghost text-xs" onClick={() => onMove(-1)} disabled={i === 0} aria-label={`Subir el elemento ${i + 1}`}>
        ↑ Subir
      </button>
      <button type="button" className="btn-ghost text-xs" onClick={() => onMove(1)} disabled={i === n - 1} aria-label={`Bajar el elemento ${i + 1}`}>
        ↓ Bajar
      </button>
      <button type="button" className="btn-ghost text-xs text-danger" onClick={onRemove} disabled={removeDisabled} aria-label={`Quitar el elemento ${i + 1}`}>
        Quitar
      </button>
      <span className="ml-auto text-xs text-muted">Posición {i + 1}</span>
    </div>
  );
}

export function moveItem<T>(xs: T[], i: number, d: -1 | 1): T[] {
  const j = i + d;
  if (j < 0 || j >= xs.length) return xs;
  const c = [...xs];
  [c[i], c[j]] = [c[j], c[i]];
  return c;
}

/** Valor numérico de un input: vacío se queda vacío (NaN → error claro al guardar) en vez de convertirse en 0. */
export const numValue = (v: string): number => (v.trim() === "" ? Number.NaN : Number(v));
export const numText = (n: number) => (Number.isFinite(n) ? String(n) : "");

/** Aviso cuando hay enlaces del menú que apuntan a esta sección y la sección está oculta o vacía. */
export function NavLinksWarning({ count, hidden }: { count: number; hidden: boolean }) {
  if (!count) return null;
  return (
    <p className={`rounded-lg border px-3 py-2 text-xs ${hidden ? "border-warn/40 bg-warn/10 text-warn" : "border-border text-muted"}`}>
      {hidden
        ? `Hay ${count} enlace${count > 1 ? "s" : ""} del menú que apunta${count > 1 ? "n" : ""} a esta sección. Mientras esté oculta o vacía no se muestra${count > 1 ? "n" : ""} en la web.`
        : `${count} enlace${count > 1 ? "s" : ""} del menú apunta${count > 1 ? "n" : ""} a esta sección.`}
    </p>
  );
}
