import Image from "next/image";
import { SiteLink } from "@/components/site/ui";
import type { StepItem, StepsContent } from "@/lib/site-content";
import type { PricingParams } from "@/lib/pricing";
import { EarningsSlider } from "./EarningsSlider";
import { PaymentPhone } from "./PaymentPhone";

/** Reloj con manecillas en movimiento (ilustración propia, colores del tema). */
function Clock() {
  return (
    <div className="pointer-events-none absolute -bottom-24 -right-16 h-[340px] w-[340px] text-foreground sm:-bottom-28 sm:-right-20 sm:h-[400px] sm:w-[400px]" aria-hidden>
      <svg viewBox="0 0 200 200" className="h-full w-full drop-shadow-xl">
        <defs>
          <radialGradient id="vz-face" cx="40%" cy="35%">
            <stop offset="0" style={{ stopColor: "var(--surface)" }} />
            <stop offset="1" style={{ stopColor: "var(--border)" }} />
          </radialGradient>
        </defs>
        <circle cx="100" cy="100" r="96" fill="currentColor" />
        <circle cx="100" cy="100" r="88" fill="url(#vz-face)" />
        {Array.from({ length: 60 }, (_, i) => (
          <line
            key={i}
            x1="100"
            y1="16"
            x2="100"
            y2={i % 5 === 0 ? "26" : "21"}
            stroke="currentColor"
            strokeWidth={i % 5 === 0 ? 3 : 1.2}
            opacity={i % 5 === 0 ? 1 : 0.5}
            transform={`rotate(${i * 6} 100 100)`}
          />
        ))}
        {/* hora fija (señala las 3 min) */}
        <line x1="100" y1="100" x2="100" y2="52" stroke="currentColor" strokeWidth="7" strokeLinecap="round" transform="rotate(95 100 100)" />
        <line className="vz-minute" x1="100" y1="100" x2="100" y2="36" stroke="currentColor" strokeWidth="5" strokeLinecap="round" transform="rotate(20 100 100)" />
        <line className="vz-second" x1="100" y1="112" x2="100" y2="28" style={{ stroke: "var(--brand)" }} strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="100" cy="100" r="5" style={{ fill: "var(--brand)" }} />
      </svg>
    </div>
  );
}

/** Espacio que se reserva bajo el texto para que la ilustración (posicionada abajo) nunca lo tape. */
const RESERVE: Record<StepItem["visual"], string> = {
  clock: "pb-[260px] sm:pb-[300px]",
  earnings: "pb-[240px]",
  payment: "pb-[340px] sm:pb-[360px]",
  image: "pb-[58%]",
  none: "",
};

function Visual({ step, content, pricing }: { step: StepItem; content: StepsContent; pricing: PricingParams }) {
  switch (step.visual) {
    case "clock":
      return <Clock />;
    case "earnings":
      return (
        <div className="absolute bottom-6 left-6 right-6">
          <EarningsSlider {...content.earnings} pricing={pricing} />
        </div>
      );
    case "payment":
      return <PaymentPhone app={content.payment.app_name} messages={content.payment.messages ?? []} time={content.payment.time} />;
    case "image":
      return step.image ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[55%]">
          <Image src={step.image} alt={step.image_alt ?? ""} fill sizes="(min-width: 1024px) 33vw, (min-width: 768px) 50vw, 100vw" className="object-contain object-bottom" />
        </div>
      ) : null;
    default:
      return null;
  }
}

/** "Empieza a ganar en solo 3 pasos": tarjetas altas con ilustración animada. */
export function Steps({ content, pricing }: { content: StepsContent; pricing: PricingParams }) {
  if (!content.enabled || content.steps.length === 0) return null;
  const n = content.steps.length;
  const cols = n >= 4 ? "md:grid-cols-2 xl:grid-cols-4" : n === 3 ? "lg:grid-cols-3" : n === 2 ? "md:grid-cols-2" : "";
  return (
    <section id="como-funciona" className="scroll-mt-16 py-16 sm:py-24">
      <div className="mx-auto max-w-[1380px] px-4 sm:px-6">
        <div className="text-center" data-reveal>
          {content.eyebrow && (
            <p className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground/80">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-soft text-brand-ink" aria-hidden>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" /></svg>
              </span>
              {content.eyebrow}
            </p>
          )}
          <h2 className="mt-3 text-4xl font-bold leading-[1.02] tracking-tight sm:text-6xl">
            {content.title}
            <br />
            <span className="text-brand-display">{content.highlight}</span>
          </h2>
        </div>
        <ol className={`mt-12 grid gap-5 sm:mt-16 ${cols}`}>
          {content.steps.map((s, i) => (
            <li key={i} className={`relative min-h-[460px] overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface p-7 sm:min-h-[520px] ${RESERVE[s.visual] ?? ""}`} data-reveal data-reveal-delay={String(i * 140)}>
              <div className="relative z-10">
                <h3 className="flex items-baseline gap-2 text-lg font-semibold">
                  <span className="font-display text-brand-ink">{i + 1}</span>
                  {s.title}
                </h3>
                <p className="mt-3 max-w-xs text-muted">{s.text}</p>
              </div>
              <Visual step={s} content={content} pricing={pricing} />
            </li>
          ))}
        </ol>
        {content.cta_label && content.cta_href && (
          <div className="mt-10 text-center" data-reveal data-reveal-delay="200">
            <SiteLink href={content.cta_href} className="btn-primary btn-lg">
              {content.cta_label}
            </SiteLink>
          </div>
        )}
      </div>
    </section>
  );
}
