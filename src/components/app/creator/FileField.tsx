"use client";
import { useId, useRef } from "react";
import { Icon, type IconName } from "@/components/app/icons";

/**
 * Selector de archivo accesible (#127): el input se oculta solo a la vista (sr-only), así se llega con el teclado y
 * el foco se ve en la caja. Mismo aspecto que antes.
 */
export function FileField({
  label,
  placeholder,
  accept,
  file,
  onFile,
  icon = "upload",
  className = "flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-foreground/20 px-3 py-2 text-xs hover:border-brand/60",
  inputRef,
  children,
  disabled = false,
}: {
  label: string;
  placeholder: string;
  accept: string;
  file: File | null;
  onFile: (f: File | null) => void;
  icon?: IconName;
  className?: string;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  children?: React.ReactNode;
  /** Desactiva la elección de archivo (y lo muestra atenuado). */
  disabled?: boolean;
}) {
  const id = useId();
  const own = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? own;
  return (
    <label htmlFor={id} className={`vz-file ${className}${disabled ? " pointer-events-none opacity-50" : ""}`} aria-disabled={disabled || undefined}>
      <input ref={ref} id={id} type="file" accept={accept} className="sr-only" aria-label={label} disabled={disabled} onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
      {children ?? (
        <>
          <Icon name={icon} size={16} className="shrink-0 text-brand" />
          <span className="truncate">{file ? `${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB)` : placeholder}</span>
        </>
      )}
    </label>
  );
}

/** Barra de progreso de una subida con botón para cancelarla (#122). */
export function UploadProgress({ percent, onCancel }: { percent: number | null; onCancel: () => void }) {
  if (percent == null) return null;
  return (
    <div className="flex items-center gap-2 text-xs" role="status" aria-live="polite">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/[0.07]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label="Progreso de la subida">
        <span className="block h-full bg-brand transition-[width]" style={{ width: `${percent}%` }} />
      </div>
      <span className="w-10 text-right tabular-nums text-subtle">{percent} %</span>
      {percent < 100 && (
        <button type="button" className="vz-text-btn text-dim hover:text-danger" onClick={onCancel}>
          Cancelar
        </button>
      )}
    </div>
  );
}
