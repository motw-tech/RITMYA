import Link from "next/link";
import { Logo, type LogoImage } from "@/components/Logo";

/**
 * Marca de la web pública: con imagen subida en Admin → Diseño, esa imagen; si no, el monograma (cuadrado naranja con
 * cuatro barras de ecualizador), el nombre y una línea en mono.
 */
export function SiteLogo({ image, tagline = "Creadores para música" }: { image?: LogoImage; tagline?: string }) {
  if (image?.src) return <Logo image={image} />;
  const name = image?.name || "Ritmya";
  return (
    <Link href="/" className="group inline-flex items-center gap-3" aria-label={name}>
      <span className="flex h-10 w-10 items-end justify-center gap-[3px] rounded-[6px] bg-brand px-2 pb-2.5" aria-hidden>
        {[0.45, 0.85, 0.6, 1].map((h, i) => (
          <span key={i} className="w-[4px] rounded-[1px] bg-[#160804] transition-transform duration-300 group-hover:scale-y-110" style={{ height: `${h * 18}px`, transformOrigin: "bottom" }} />
        ))}
      </span>
      <span className="flex flex-col leading-none">
        <span className="font-display text-xl font-bold tracking-tight text-foreground">{name.toUpperCase()}</span>
        <span className="r-mono mt-1.5 hidden text-[9px] text-muted sm:block">{tagline}</span>
      </span>
    </Link>
  );
}
