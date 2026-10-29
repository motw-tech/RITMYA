import Link from "next/link";
import type { StepItem, StepsContent } from "@/lib/config";
import { EarningsSlider } from "./EarningsSlider";

/** Reloj con manecillas en movimiento (ilustración propia). */
function Clock() {
  return (
    <div className="pointer-events-none absolute -bottom-24 -right-16 h-[340px] w-[340px] sm:-bottom-28 sm:-right-20 sm:h-[400px] sm:w-[400px]" aria-hidden>
      <svg viewBox="0 0 200 200" className="h-full w-full drop-shadow-xl">
        <defs>
          <radialGradient id="vz-face" cx="40%" cy="35%">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="1" stopColor="#e9e4da" />
          </radialGradient>
        </defs>
        <circle cx="100" cy="100" r="96" fill="#14213d" />
        <circle cx="100" cy="100" r="88" fill="url(#vz-face)" />
        {Array.from({ length: 60 }, (_, i) => (
          <line
            key={i}
            x1="100"
            y1="16"
            x2="100"
            y2={i % 5 === 0 ? "26" : "21"}
            stroke="#14213d"
            strokeWidth={i % 5 === 0 ? 3 : 1.2}
            opacity={i % 5 === 0 ? 1 : 0.5}
            transform={`rotate(${i * 6} 100 100)`}
          />
        ))}
        {/* hora fija (señala las 3 min) */}
        <line x1="100" y1="100" x2="100" y2="52" stroke="#14213d" strokeWidth="7" strokeLinecap="round" transform="rotate(95 100 100)" />
        <line className="vz-minute" x1="100" y1="100" x2="100" y2="36" stroke="#14213d" strokeWidth="5" strokeLinecap="round" transform="rotate(20 100 100)" />
        <line className="vz-second" x1="100" y1="112" x2="100" y2="28" stroke="#ff5a36" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="100" cy="100" r="5" fill="#ff5a36" />
      </svg>
    </div>
  );
}

/** Móvil con una notificación push que entra y sale. */
function PaymentPhone({ app, message, time }: { app: string; message: string; time: string }) {
  return (
    <div className="pointer-events-none absolute -bottom-40 left-1/2 w-[260px] -translate-x-1/2 sm:w-[280px]" aria-hidden>
      <div className="relative aspect-[9/17] rounded-[2.4rem] border-[8px] border-border bg-background">
        <div className="absolute left-1/2 top-2 h-4 w-20 -translate-x-1/2 rounded-full bg-border" />
        <div className="vz-notify absolute left-2 right-2 top-10 rounded-2xl bg-brand p-3 text-white shadow-[0_10px_30px_rgba(255,90,54,.35)]">
          <div className="flex items-center justify-between text-[10px] text-white/85">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3.5 w-3.5 rounded-[4px] bg-white/90" />
              {app}
            </span>
            <span>{time}</span>
          </div>
          <p className="mt-1.5 text-center text-xs font-semibold leading-snug">{message}</p>
        </div>
        <div className="absolute left-4 right-4 top-[7.2rem] space-y-2 opacity-60">
          <div className="h-3 w-2/3 rounded bg-border" />
          <div className="h-3 w-1/2 rounded bg-border" />
        </div>
      </div>
    </div>
  );
}

function Visual({ step, content }: { step: StepItem; content: StepsContent }) {
  switch (step.visual) {
    case "clock":
      return <Clock />;
    case "earnings":
      return (
        <div className="absolute bottom-6 left-6 right-6">
          <EarningsSlider {...content.earnings} />
        </div>
      );
    case "payment":
      return <PaymentPhone app={content.payment.app_name} message={content.payment.message} time={content.payment.time} />;
    case "image":
      return step.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={step.image} alt="" className="pointer-events-none absolute inset-x-0 bottom-0 max-h-[60%] w-full object-contain object-bottom" loading="lazy" />
      ) : null;
    default:
      return null;
  }
}

/** "Empieza a ganar en solo 3 pasos": tarjetas altas con ilustración animada. */
export function Steps({ content }: { content: StepsContent }) {
  if (!content.enabled || content.steps.length === 0) return null;
  const cols = content.steps.length >= 4 ? "lg:grid-cols-4" : content.steps.length === 3 ? "md:grid-cols-3" : content.steps.length === 2 ? "md:grid-cols-2" : "";
  return (
    <section id="como-funciona" className="py-16 sm:py-24">
      <div className="mx-auto max-w-[1380px] px-4 sm:px-6">
        <div className="text-center">
          {content.eyebrow && (
            <p className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground/80">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-soft text-brand" aria-hidden>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" /></svg>
              </span>
              {content.eyebrow}
            </p>
          )}
          <h2 className="mt-3 text-4xl font-bold leading-[1.02] tracking-tight sm:text-6xl">
            {content.title}
            <br />
            <span className="text-brand">{content.highlight}</span>
          </h2>
        </div>
        <ol className={`mt-12 grid gap-5 sm:mt-16 ${cols}`}>
          {content.steps.map((s, i) => (
            <li key={i} className="relative min-h-[460px] overflow-hidden rounded-[var(--radius-card)] border border-border bg-white p-7 sm:min-h-[520px]">
              <p className="flex items-baseline gap-2 text-lg font-semibold">
                <span className="font-display text-brand">{i + 1}</span>
                {s.title}
              </p>
              <p className="mt-3 max-w-xs text-muted">{s.text}</p>
              <Visual step={s} content={content} />
            </li>
          ))}
        </ol>
        {content.cta_label && (
          <div className="mt-10 text-center">
            <Link href={content.cta_href || "#"} className="btn-primary btn-lg">
              {content.cta_label}
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
