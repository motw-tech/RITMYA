/**
 * Ecualizador decorativo del hero: barras que suben y bajan a ritmos distintos, más altas hacia el centro, como el
 * espectro de una canción. Valores deterministas (el HTML del servidor y del navegador coinciden). Sin animación con
 * «reducir movimiento» (globals.css, .r-eq).
 */
export function Equalizer({ bars = 72, className = "" }: { bars?: number; className?: string }) {
  // Pseudoaleatorio fijo (sin Math.random: mismo resultado en servidor y cliente).
  const rnd = (i: number) => {
    const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  return (
    <div aria-hidden className={`r-eq flex items-end gap-[3px] sm:gap-[5px] ${className}`}>
      {Array.from({ length: bars }, (_, i) => {
        const center = 1 - Math.abs(i - bars / 2) / (bars / 2); // 0 en los bordes, 1 en el centro
        const hi = 0.35 + 0.65 * Math.min(1, center * 0.9 + rnd(i) * 0.5);
        const lo = 0.08 + rnd(i + 99) * 0.18;
        const hot = rnd(i + 7) > 0.82;
        return (
          <span
            key={i}
            style={
              {
                "--hi": hi.toFixed(2),
                "--lo": lo.toFixed(2),
                "--mid": ((hi + lo) / 2).toFixed(2),
                "--d": `${(1.1 + rnd(i + 3) * 1.6).toFixed(2)}s`,
                "--delay": `${(-rnd(i + 5) * 2).toFixed(2)}s`,
                height: "100%",
                background: hot
                  ? "linear-gradient(to top, var(--brand), color-mix(in srgb, var(--brand) 25%, transparent))"
                  : "linear-gradient(to top, rgba(244,239,231,.22), rgba(244,239,231,.02))",
              } as React.CSSProperties
            }
          />
        );
      })}
    </div>
  );
}
