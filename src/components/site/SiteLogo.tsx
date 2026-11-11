import Link from "next/link";
import { Logo, type LogoImage } from "@/components/Logo";
import { outfit } from "@/app/fonts";

/**
 * Logo de Ritmya en la web pública: el mismo wordmark de la marca (en minúscula, Outfit, con la última letra repetida
 * en eco con el color de marca). La web usa Inter Tight para el resto, así que aquí se fija Outfit. Con una imagen
 * subida en Admin → Diseño, esa imagen.
 */
export function Wordmark({ name = "Ritmya", className = "", faint = false }: { name?: string; className?: string; faint?: boolean }) {
  const word = name.toLowerCase();
  const head = word.slice(0, -1);
  const tail = word.slice(-1);
  return (
    <span className={`inline-flex items-baseline font-bold tracking-tight ${className}`} style={{ fontFamily: outfit.style.fontFamily, letterSpacing: "-0.01em" }} aria-hidden>
      <span>{head}</span>
      <span className="relative inline-block">
        <span>{tail}</span>
        <span className={`absolute left-[0.22em] top-0 ${faint ? "text-brand/[0.16]" : "text-brand/60"}`}>{tail}</span>
        <span className={`absolute left-[0.44em] top-0 ${faint ? "text-brand/[0.08]" : "text-brand/30"}`}>{tail}</span>
      </span>
    </span>
  );
}

export function SiteLogo({ image }: { image?: LogoImage }) {
  if (image?.src) return <Logo image={image} />;
  const name = image?.name || "Ritmya";
  return (
    <Link href="/" className="inline-flex items-center text-foreground" aria-label={name}>
      <Wordmark name={name} className="text-[1.7rem]" />
    </Link>
  );
}
