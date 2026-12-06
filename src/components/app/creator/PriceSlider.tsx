"use client";
import { useState } from "react";
import { formatEur } from "@/lib/pricing";
import { formatEurInput, parseEurInput } from "@/lib/money-input";

/**
 * Precio por vídeo en euros: campo de texto + deslizador acotado (#237). Lo usan el asistente, Mi cuenta, la propuesta
 * en una campaña y la contraoferta del artista. `clampEur` deja el valor dentro de los límites, en céntimos.
 *
 * El campo es de texto con `inputMode="decimal"` y su propio analizador (C10 de la auditoría de Joan): con
 * `type=number`, WebKit en es-ES leía «12.75» como 1.275 €. Acepta «12,50», «12.5» o «12 €» (parseEurInput).
 */
export const clampEur = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round((Number.isFinite(v) ? v : min) * 100) / 100));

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
  // Lo que hay escrito: se respeta mientras se teclea («12,» o «12,5») y se rehace si el valor cambia por fuera (la barra).
  const [text, setText] = useState(() => formatEurInput(Number.isFinite(value) ? value : null));
  const [bad, setBad] = useState(false);
  // Valor que ya se ha pintado: si cambia por fuera (la barra, «recomendado»), se rehace el texto en el mismo render.
  const [seen, setSeen] = useState(value);
  if (!Object.is(seen, value)) {
    setSeen(value);
    const v = Number.isFinite(value) ? value : null;
    if (parseEurInput(text) !== v) setText(formatEurInput(v));
  }
  return (
    <div>
      <div className="flex items-center gap-3">
        {showNumber && (
          <input
            id={id}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            className={inputClass}
            value={text}
            placeholder="€"
            onChange={(e) => {
              const t = e.target.value;
              setText(t);
              const n = parseEurInput(t);
              setBad(t.trim() !== "" && n == null);
              // Mientras no se entiende (p. ej. «12,5,»), el precio se queda como estaba; vacío, sin precio.
              if (n != null) onChange(n);
              else if (t.trim() === "") onChange(Number.NaN);
            }}
            onBlur={() => {
              setBad(false);
              setText(formatEurInput(typed));
              onChange(typed);
            }}
            aria-invalid={bad || undefined}
            aria-describedby={`${id}-range${bad ? ` ${id}-bad` : ""}`}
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
      {bad && <p id={`${id}-bad`} className="mt-1 text-xs text-danger">Escribe el precio en euros, por ejemplo 12 o 12,50.</p>}
      <div id={`${id}-range`} className={showRange ? "mt-1 flex justify-between text-[11px] text-dim" : "sr-only"}>
        <span>{formatEur(min * 100)}</span>
        {hint && <span>{hint}</span>}
        <span>{formatEur(max * 100)}</span>
      </div>
    </div>
  );
}
