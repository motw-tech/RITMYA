import type { Metadata } from "next";
import { CtaBand, Faq, Section, SiteLink } from "@/components/site/ui";
import { RotatingWord } from "@/components/site/RotatingWord";
import { Testimonials } from "@/components/site/Testimonials";
import { PhoneFeed, type FeedItem } from "@/components/site/PhoneFeed";
import { Showcase } from "@/components/site/Showcase";
import { Steps } from "@/components/site/Steps";
import { Stories } from "@/components/site/Stories";
import { GoodbyeNotice } from "@/components/site/GoodbyeNotice";
import { fillVars, getClosing, getCommissions, getCreatorMinimum, getFaq, getHero, getHeroVideos, getHomeStats, getPricingParams, getShowcase, getSteps, getStories, getTestimonials } from "@/lib/config";
import { formatCompact, formatInt, formatPct } from "@/lib/format";
import { jsonLd, pageMetadata, SITE_DESCRIPTION } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const hero = await getHero();
  return pageMetadata("home", { description: hero.subtitle || SITE_DESCRIPTION, path: "/" });
}

/** Tarjetas ilustrativas del móvil cuando aún no hay vídeos: sin cifras inventadas y marcadas como ejemplo. */
const EXAMPLE_FEED: FeedItem[] = [
  { handle: "@tu_creadora", caption: "Así se verá tu canción en cuentas reales", sound: "Tu single · sonido original" },
  { handle: "@tu_creador", caption: "Solo pagas los vídeos publicados que cumplen tu brief", sound: "Tu single · sonido original" },
  { handle: "@creadores_con_cara", caption: "Humor, baile, lifestyle… con tu sound", sound: "Tu single · sonido original" },
];

export default async function HomePage() {
  const [stats, faq, testimonials, heroVideos, hero, showcase, steps, stories, closing, commissions, pricing, minimum] = await Promise.all([
    getHomeStats(),
    getFaq(),
    getTestimonials(),
    getHeroVideos(),
    getHero(),
    getShowcase(),
    getSteps(),
    getStories(),
    getClosing(),
    getCommissions(),
    getPricingParams(),
    getCreatorMinimum(),
  ]);
  // Píldora de cifras: solo las que son mayores que 0 (nunca "+0").
  const pill = [
    stats.creators > 0 && { n: formatInt(stats.creators), t: stats.creators === 1 ? "creador ya se ha unido" : "creadores ya se han unido" },
    stats.videos > 0 && { n: formatInt(stats.videos), t: "vídeos publicados" },
    stats.views > 0 && { n: formatCompact(stats.views), t: "views conseguidas" },
  ].filter(Boolean) as { n: string; t: string }[];
  const vars = { comision_retirada: formatPct(commissions.early_payout_pct).replace(" %", ""), plazo_cobro: String(commissions.payout_wait_days), comision_servicio: formatPct(commissions.artist_pct).replace(" %", ""), comision_creador: formatPct(commissions.creator_fee_pct).replace(" %", ""), minimo_seguidores: formatInt(minimum.min_followers), minimo_views: formatInt(minimum.min_avg_views) };
  const faqItems = faq.enabled ? faq.items.map((f) => ({ q: f.q, a: fillVars(f.a, vars) })) : [];
  const faqLd = faqItems.length
    ? { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faqItems.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) }
    : null;

  return (
    <>
      <GoodbyeNotice />
      {/* 1 · Hero (Admin → Web → 1 · Hero): texto + móvil con los vídeos (2 · Vídeos del móvil).
          El texto no lleva animación de aparición: es lo primero que se pinta (LCP) y se ve sin JavaScript. */}
      <section className="relative overflow-hidden bg-[radial-gradient(ellipse_at_top,color-mix(in_srgb,var(--brand)_14%,transparent),transparent_60%)] pt-10 pb-6 sm:pt-16 sm:pb-10">
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[.35] [background-image:radial-gradient(var(--border)_1px,transparent_1px)] [background-size:28px_28px]" />
        <div className="relative mx-auto max-w-[1380px] px-4 sm:px-6">
          <div className="grid grid-cols-1 items-center gap-10 md:grid-cols-[minmax(0,1fr)_auto] md:gap-12">
            <div>
              {pill.length > 0 ? (
                <p className="inline-flex flex-wrap items-center gap-2 rounded-full border border-border bg-surface px-4 py-2 text-base shadow-sm">
                  <span className="flex -space-x-1.5" aria-hidden>
                    {["bg-brand", "bg-accent", "bg-foreground"].map((c) => (
                      <span key={c} className={`h-5 w-5 rounded-full border-2 border-surface ${c}`} />
                    ))}
                  </span>
                  {pill.map((p, i) => (
                    <span key={p.t}>
                      {i > 0 && <span className="mr-2 text-muted" aria-hidden>·</span>}
                      <strong>+{p.n}</strong> {p.t}
                    </span>
                  ))}
                </p>
              ) : (
                hero.eyebrow && <p className="eyebrow text-sm sm:text-base">{hero.eyebrow}</p>
              )}
              <h1 className="mt-6 text-5xl font-bold leading-[1.02] tracking-tight sm:text-7xl lg:text-[5.6rem]">
                {hero.words.length > 1 ? (
                  <>
                    {/* Texto accesible estable (una sola lectura, con todas las frases); la parte animada es decorativa. */}
                    <span className="sr-only">
                      {hero.title} {hero.words.join(", ")}
                    </span>
                    <span aria-hidden>
                      {hero.title}
                      <br />
                      <RotatingWord className="text-brand-display" words={hero.words} interval={hero.word_interval_ms} />
                    </span>
                  </>
                ) : (
                  <>
                    {hero.title}
                    <br />
                    <span className="text-brand-display">{hero.words[0]}</span>
                  </>
                )}
              </h1>
              {hero.subtitle && <p className="mt-7 max-w-2xl text-xl text-muted sm:text-2xl sm:leading-snug">{hero.subtitle}</p>}
              <div className="mt-10 flex flex-wrap gap-4">
                <SiteLink href={hero.primary_href} className="btn-primary btn-lg">
                  {hero.primary_label}
                </SiteLink>
                {hero.secondary_label && hero.secondary_href && (
                  <SiteLink href={hero.secondary_href} className="btn-secondary btn-lg">
                    {hero.secondary_label}
                  </SiteLink>
                )}
              </div>
            </div>
            <div className="flex justify-center pb-6 md:justify-end" data-reveal="scale" data-reveal-delay="200">
              <PhoneFeed items={heroVideos.length ? heroVideos : EXAMPLE_FEED} example={heroVideos.length === 0} interval={hero.phone_interval_ms} />
            </div>
          </div>
        </div>
      </section>

      {/* 3 · Presentación (solo con tarjetas reales) */}
      <Showcase content={showcase} />

      {/* 4 · Pasos */}
      <Steps content={steps} pricing={pricing} />

      {/* 5 · Historias: resultados de campañas y reseñas (solo con tarjetas reales) */}
      <Stories content={stories} />

      {/* 6 · Testimonios */}
      {testimonials.enabled && testimonials.items.length > 0 && (
        <Section eyebrow={testimonials.eyebrow} title={testimonials.title}>
          <Testimonials items={testimonials.items} />
        </Section>
      )}

      {/* 7 · Preguntas frecuentes */}
      {faqItems.length > 0 && (
        <Section id="faq">
          <Faq items={faqItems} eyebrow={faq.eyebrow} title={faq.title} highlight={faq.highlight} />
        </Section>
      )}

      {/* 8 · Cierre */}
      {closing.enabled && (
        <CtaBand
          title={closing.title}
          text={closing.text || undefined}
          primary={{ href: closing.primary_href, label: closing.primary_label }}
          secondary={closing.secondary_label && closing.secondary_href ? { href: closing.secondary_href, label: closing.secondary_label } : undefined}
        />
      )}
      {faqLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(faqLd) }} />}
    </>
  );
}
