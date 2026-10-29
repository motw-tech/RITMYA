import Link from "next/link";
import type { ShowcaseCard, ShowcaseContent } from "@/lib/config";

const PLACEHOLDER: ShowcaseCard[] = [
  { name: "Tu artista", role: "Artista" },
  { name: "Tu creador", role: "Creador" },
  { name: "Tu sello", role: "Sello" },
  { name: "Tu podcast", role: "Podcast" },
  { name: "Tu marca", role: "Marca" },
];

const GRADIENTS = [
  "linear-gradient(135deg,#ff5a36,#ffb199)",
  "linear-gradient(135deg,#14213d,#3b4f7a)",
  "linear-gradient(135deg,#c7f464,#4f9d4a)",
  "linear-gradient(135deg,#7b3fe4,#ff5a36)",
  "linear-gradient(135deg,#0ea5e9,#14213d)",
];

function Card({ c, i, example }: { c: ShowcaseCard; i: number; example: boolean }) {
  return (
    <li className="relative h-[220px] w-[300px] shrink-0 overflow-hidden rounded-2xl bg-foreground text-white sm:h-[260px] sm:w-[360px]">
      {c.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={c.image} alt="" className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
      ) : (
        <div className="absolute inset-0" style={{ background: GRADIENTS[i % GRADIENTS.length] }} />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/10 to-black/20" />
      {example && <span className="absolute right-3 top-3 rounded-full bg-white/20 px-2 py-0.5 text-[10px] uppercase tracking-wide">Ejemplo</span>}
      <div className="absolute left-4 top-4 flex items-center gap-3">
        {c.avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.avatar} alt="" className="h-11 w-11 rounded-full border-2 border-white object-cover" loading="lazy" />
        ) : (
          <span className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-white bg-brand text-base font-bold">{c.name.slice(0, 1).toUpperCase()}</span>
        )}
        <div>
          <p className="text-base font-semibold leading-tight">{c.name}</p>
          <p className="text-sm text-white/80">{c.role}</p>
        </div>
      </div>
    </li>
  );
}

function Row({ cards, example, reverse, offset }: { cards: ShowcaseCard[]; example: boolean; reverse?: boolean; offset: number }) {
  const track = Array.from({ length: Math.max(2, Math.ceil(8 / cards.length)) }, () => cards).flat();
  const duration = `${Math.max(28, track.length * 5)}s`;
  return (
    <ul className={`vz-marquee flex w-max gap-5 px-4 sm:gap-6 ${reverse ? "vz-marquee-reverse" : ""}`} style={{ "--marquee-duration": duration } as React.CSSProperties}>
      {[...track, ...track].map((c, i) => (
        <Card key={i} c={c} i={i + offset} example={example} />
      ))}
    </ul>
  );
}

/** Sección blanca de presentación: titular enorme + carrusel infinito (dos filas en sentidos opuestos) + frase y botones. */
export function Showcase({ content }: { content: ShowcaseContent }) {
  if (!content.enabled) return null;
  const example = content.cards.length === 0;
  const cards = example ? PLACEHOLDER : content.cards;
  // Con 4 o más tarjetas, dos filas en sentidos opuestos; si no, una.
  const two = cards.length >= 4;
  const half = Math.ceil(cards.length / 2);
  const rows = two ? [cards.slice(0, half), cards.slice(half)] : [cards];
  return (
    <section id="creadores" className="scroll-mt-16 bg-white py-20 sm:py-28 lg:py-36">
      <div className="mx-auto max-w-5xl px-4 text-center sm:px-6" data-reveal>
        <h2 className="text-4xl font-bold leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl">
          {content.title}
          <br />
          <span className="text-brand">{content.highlight}</span>
        </h2>
        {content.subtitle && <p className="mt-6 text-lg text-muted sm:text-2xl">{content.subtitle}</p>}
      </div>
      <div className="mt-14 space-y-5 overflow-hidden sm:mt-20 sm:space-y-6 [mask-image:linear-gradient(90deg,transparent,black_8%,black_92%,transparent)]" data-reveal="fade" data-reveal-delay="150">
        {rows.map((r, k) => (
          <Row key={k} cards={r} example={example} reverse={k % 2 === 1} offset={k * half} />
        ))}
      </div>
      {(content.rating || content.tagline || content.primary_label) && (
        <div className="mx-auto mt-14 max-w-xl px-4 text-center sm:mt-20" data-reveal data-reveal-delay="100">
          {content.rating && (
            <p className="flex items-center justify-center gap-1.5 text-sm text-muted">
              <span className="text-brand" aria-hidden>★</span>
              {content.rating}
            </p>
          )}
          {content.tagline && <p className="mt-3 text-lg text-muted sm:text-xl">{content.tagline}</p>}
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            {content.primary_label && (
              <Link href={content.primary_href || "#"} className="btn-primary">
                {content.primary_label}
              </Link>
            )}
            {content.secondary_label && (
              <Link href={content.secondary_href || "#"} className="btn-ghost">
                {content.secondary_label}
              </Link>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
