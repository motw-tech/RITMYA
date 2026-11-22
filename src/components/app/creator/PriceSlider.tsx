"use client";
import { formatEur } from "@/lib/pricing";

/**
 * Precio por vídeo en euros: campo numérico + deslizador acotado (#237). Lo usan el asistente, Mi cuenta y la
 * propuesta en una campaña. `clampEur` deja el valor dentro de los límites y en múltiplos del paso.
 */
export const clampEur = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number.isFinite(v) ? v : min)));

export function PriceSlider({
  id,
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  variant = "panel",
  showNumber = true,
  showRange = true,
  hint,
  inputMin,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (eur: number) => void;
  min: number;
  max: number;
  step?: number;
  variant?: "panel" | "auth";
  showNumber?: boolean;
  /** false: sin la fila de mínimo y máximo debajo (quien lo usa la pinta a su manera). */
  showRange?: boolean;
  hint?: string;
  /**
   * Mínimo del campo numérico si es menor que el de la barra (22/11/2026): la barra enseña el rango del creador, pero en
   * el campo se puede escribir menos, desde este valor.
   */
  inputMin?: number;
}) {
  const clamped = clampEur(value, min, max);
  const floor = inputMin != null ? Math.min(inputMin, min) : min;
  const typed = clampEur(value, floor, max);
  const pct = max > min ? ((clamped - min) / (max - min)) * 100 : 100;
  const inputClass = variant === "auth" ? "vz-auth-input max-w-32" : "input max-w-28";
  return (
    <div>
      <div className="flex items-center gap-3">
        {showNumber && (
          <input
            id={id}
            type="number"
            inputMode="numeric"
            className={inputClass}
            min={floor}
            max={max}
            step={1}
            value={Number.isFinite(value) ? value : ""}
            onChange={(e) => onChange(Number(e.target.value))}
            onBlur={() => onChange(typed)}
            aria-describedby={`${id}-range`}
          />
        )}
        <input
          id={showNumber ? `${id}-slider` : id}
          type="range"
          className="vz-range flex-1"
          min={min}
          max={max}
          step={step}
          value={clamped}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-label={showNumber ? `${label} (deslizador)` : label}
          aria-valuetext={formatEur(clamped * 100)}
          aria-describedby={`${id}-range`}
          style={{ "--pct": `${pct}%` } as React.CSSProperties}
        />
      </div>
      <div id={`${id}-range`} className={showRange ? "mt-1 flex justify-between text-[11px] text-dim" : "sr-only"}>
        <span>{formatEur(min * 100)}</span>
        {hint && <span>{hint}</span>}
        <span>{formatEur(max * 100)}</span>
      </div>
    </div>
  );
}
