import Image from "next/image";
import Link from "next/link";

/**
 * Logo de la web: la imagen subida en Admin → Diseño o, si no hay, el wordmark de texto con el nombre del sitio.
 * En el wordmark, la última letra repetida con opacidad decreciente es el recurso de "eco".
 */
export interface LogoImage {
  src?: string;
  height?: number;
  name?: string;
}

export function Logo({ className = "", href = "/", image }: { className?: string; href?: string; image?: LogoImage }) {
  const name = image?.name || "Ritmya";
  if (image?.src) {
    const h = image.height || 28;
    return (
      <Link href={href} className={`inline-flex min-w-0 max-w-[calc(100vw-6.5rem)] items-center ${className}`} style={{ height: h }}>
        {/* Alto fijo (el header no salta al cargar); el ancho sale de la proporción de la imagen. */}
        <Image src={image.src} alt={name} height={h} width={h * 5} priority unoptimized={/\.svg($|\?)/i.test(image.src)} className="max-h-14 max-w-full object-contain object-left" style={{ height: h, width: "auto" }} />
      </Link>
    );
  }
  const word = name.toLowerCase();
  const head = word.slice(0, -1);
  const tail = word.slice(-1);
  return (
    <Link href={href} className={`font-display inline-flex items-baseline text-xl font-bold tracking-tight text-foreground ${className}`} aria-label={name}>
      <span aria-hidden>{head}</span>
      <span className="relative inline-block" aria-hidden>
        <span>{tail}</span>
        <span className="absolute left-[0.22em] top-0 text-brand/60">{tail}</span>
        <span className="absolute left-[0.44em] top-0 text-brand/30">{tail}</span>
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
      r
    </span>
  );
}
