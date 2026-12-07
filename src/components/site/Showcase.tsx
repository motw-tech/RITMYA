import Image from "next/image";
import { SiteLink } from "@/components/site/ui";
import { MarqueePause } from "@/components/site/MarqueePause";
import type { ShowcaseCard, ShowcaseContent } from "@/lib/site-content";
import { THEME_GRADIENTS } from "./theme-gradients";

/** Tarjetas de muestra: solo en la vista previa del admin, nunca en la web pública. */
const PLACEHOLDER: ShowcaseCard[] = [
  { name: "Tu artista", role: "Artista" },
  { name: "Tu creador", role: "Creador" },
  { name: "Tu sello", role: "Sello" },
  { name: "Tu podcast", role: "Podcast" },
  { name: "Tu marca", role: "Marca" },
];


function Card({ c, i, example }: { c: ShowcaseCard; i: number; example: boolean }) {
  return (
    <li className="relative h-[220px] w-[300px] shrink-0 overflow-hidden rounded-2xl bg-foreground text-white sm:h-[260px] sm:w-[360px]">
      {c.image ? (
        <Image src={c.image} alt={c.image_alt || `Campaña de ${c.name} en TikTok`} fill sizes="(min-width: 640px) 360px, 300px" className="object-cover" />
      ) : (
        <div className="absolute inset-0" style={{ background: THEME_GRADIENTS[i % THEME_GRADIENTS.length] }} />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/10 to-black/20" />
      {example && <span className="absolute right-3 top-3 rounded-full bg-black/50 px-2.5 py-1 text-xs font-semibold uppercase tracking-wide">Ejemplo</span>}
      <div className="absolute left-4 top-4 flex items-center gap-3">
        {c.avatar ? (
          <Image src={c.avatar} alt="" width={44} height={44} className="h-11 w-11 rounded-full border-2 border-white object-cover" />
        ) : (
          <span className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-white bg-brand text-base font-bold" aria-hidden>
            {c.name.slice(0, 1).toUpperCase()}
          </span>
        )}
        <div>
          <p className="text-base font-semibold leading-tight">{c.name}</p>
          <p className="text-sm text-white/80">{c.role}</p>
        </div>
      </div>
    </li>
  );
}

function Row({ cards, example, reverse, offset, label }: { cards: ShowcaseCard[]; example: boolean; reverse?: boolean; offset: number; label: string }) {
  const track = Array.from({ length: Math.max(2, Math.ceil(8 / cards.length)) }, () => cards).flat();
  const duration = `${Math.max(28, track.length * 5)}s`;
  const list = (hidden: boolean) => (
    <ul className="flex shrink-0 gap-5 pr-5 sm:gap-6 sm:pr-6" aria-label={hidden ? undefined : label} aria-hidden={hidden || undefined}>
      {track.map((c, i) => (
        <Card key={i} c={c} i={i + offset} example={example} />
      ))}
    </ul>
  );
  // Dos copias de la pista para el bucle infinito; la segunda no existe para lectores de pantalla.
  return (
    <div className={`vz-marquee flex w-max ${reverse ? "vz-marquee-reverse" : ""}`} style={{ "--marquee-duration": duration } as React.CSSProperties}>
      {list(false)}
      {list(true)}
    </div>
  );
}

/**
 * Sección blanca de presentación: titular enorme + carrusel infinito (dos filas en sentidos opuestos) + frase y botones.
 * En la web pública solo aparece con tarjetas reales; `preview` (admin) muestra tarjetas de ejemplo si no hay.
 */
export function Showcase({ content, preview = false }: { content: ShowcaseContent; preview?: boolean }) {
  if (!content.enabled && !preview) return null;
  const example = content.cards.length === 0;
  if (example && !preview) return null;
  const cards = example ? PLACEHOLDER : content.cards;
  // Con 4 o más tarjetas, dos filas en sentidos opuestos; si no, una.
  const two = cards.length >= 4;
  const half = Math.ceil(cards.length / 2);
  const rows = two ? [cards.slice(0, half), cards.slice(half)] : [cards];
  return (
    <section id="creadores" className="scroll-mt-20 bg-surface py-20 sm:py-28 lg:py-36">
      <div className="mx-auto max-w-5xl px-4 text-center sm:px-6" data-reveal>
        <h2 className="text-4xl font-bold leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl">
          {content.title}
          <br />
          <span className="text-brand-display">{content.highlight}</span>
        </h2>
        {content.subtitle && <p className="mt-6 text-lg text-muted sm:text-2xl">{content.subtitle}</p>}
      </div>
      <MarqueePause className="mt-14 sm:mt-20">
        <div className="space-y-5 overflow-hidden sm:space-y-6 [mask-image:linear-gradient(90deg,transparent,black_8%,black_92%,transparent)]" data-reveal="fade" data-reveal-delay="150">
          {rows.map((r, k) => (
            <Row key={k} cards={r} example={example} reverse={k % 2 === 1} offset={k * half} label={rows.length > 1 ? `Artistas y creadores (fila ${k + 1})` : "Artistas y creadores"} />
          ))}
        </div>
      </MarqueePause>
      {(content.tagline || content.primary_label || (content.rating && content.rating_url)) && (
        <div className="mx-auto mt-14 max-w-xl px-4 text-center sm:mt-20" data-reveal data-reveal-delay="100">
          {/* La valoración solo se muestra con su fuente verificable. */}
          {content.rating && content.rating_url && (
            <p className="flex items-center justify-center gap-1.5 text-sm text-muted">
              <span className="text-brand-ink" aria-hidden>★</span>
              <SiteLink href={content.rating_url} className="underline-offset-2 hover:underline">
                {content.rating}
              </SiteLink>
            </p>
          )}
          {content.tagline && <p className="mt-3 text-lg text-muted sm:text-xl">{content.tagline}</p>}
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            {content.primary_label && content.primary_href && (
              <SiteLink href={content.primary_href} className="btn-primary">
                {content.primary_label}
              </SiteLink>
            )}
            {content.secondary_label && content.secondary_href && (
              <SiteLink href={content.secondary_href} className="btn-ghost">
                {content.secondary_label}
              </SiteLink>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
