import Link from "next/link";

/**
 * Wordmark provisional. Sustituir por el SVG definitivo cuando exista.
 * La "s" final repetida con opacidad decreciente es el recurso de "eco".
 */
export function Logo({ className = "", href = "/" }: { className?: string; href?: string }) {
  return (
    <Link href={href} className={`font-display inline-flex items-baseline text-xl font-bold tracking-tight text-foreground ${className}`} aria-label="Viralizamos">
      <span>viralizamo</span>
      <span className="relative inline-block">
        <span>s</span>
        <span aria-hidden className="absolute left-[0.22em] top-0 text-brand/60">s</span>
        <span aria-hidden className="absolute left-[0.44em] top-0 text-brand/30">s</span>
      </span>
    </Link>
  );
}

export function Monogram({ size = 32 }: { size?: number }) {
  return (
    <span
      className="font-display inline-flex items-center justify-center rounded-lg bg-brand font-bold text-white"
      style={{ width: size, height: size, fontSize: size * 0.6 }}
      aria-hidden
    >
      v
    </span>
  );
}
