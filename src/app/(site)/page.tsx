import type { Metadata } from "next";
import Link from "next/link";
import { Arrow, Container, CtaBand, Faq, Kicker, NumberedRows, Section, SiteLink } from "@/components/site/ui";
import { Equalizer } from "@/components/site/Equalizer";
import { Testimonials } from "@/components/site/Testimonials";
import { Stories } from "@/components/site/Stories";
import { GoodbyeNotice } from "@/components/site/GoodbyeNotice";
import { fillVars, getClosing, getCommissions, getCreatorMinimum, getFaq, getHero, getHomeStats, getPricingParams, getSteps, getStories, getTestimonials } from "@/lib/config";
import { formatCompact, formatEur, formatInt, formatPct } from "@/lib/format";
import { jsonLd, pageMetadata, SITE_DESCRIPTION } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const hero = await getHero();
  return pageMetadata("home", { description: hero.subtitle || SITE_DESCRIPTION, path: "/" });
}

/*
  Portada (rediseño del 11/11/2026). Textos editables desde Admin → Web: hero (titular, entradilla y botones), pasos,
  historias, testimonios, preguntas frecuentes y cierre. Las cifras (precio por views, comisiones, plazos, premios)
  salen de Parámetros, así que nunca se quedan desfasadas.
*/
export default async function HomePage() {
  const [stats, faq, testimonials, hero, steps, stories, closing, commissions, pricing, minimum] = await Promise.all([
    getHomeStats(),
    getFaq(),
    getTestimonials(),
    getHero(),
    getSteps(),
    getStories(),
    getClosing(),
    getCommissions(),
    getPricingParams(),
    getCreatorMinimum(),
  ]);
  const vars = { comision_retirada: formatPct(commissions.early_payout_pct).replace(" %", ""), plazo_cobro: String(commissions.payout_wait_days), comision_servicio: formatPct(commissions.artist_pct).replace(" %", ""), comision_creador: formatPct(commissions.creator_fee_pct).replace(" %", ""), minimo_seguidores: formatInt(minimum.min_followers), minimo_views: formatInt(minimum.min_avg_views) };
  const faqItems = faq.enabled ? faq.items.map((f) => ({ q: f.q, a: fillVars(f.a, vars) })) : [];
  const faqLd = faqItems.length
    ? { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faqItems.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) }
    : null;

  // Línea en mono bajo los botones: cifras reales si las hay; si no, las reglas del juego.
  const proof = [
    stats.creators > 0 && `${formatInt(stats.creators)} creadores`,
    stats.videos > 0 && `${formatInt(stats.videos)} vídeos publicados`,
    stats.views > 0 && `${formatCompact(stats.views)} views`,
  ].filter(Boolean) as string[];
  const rules = [`Mínimo ${formatInt(minimum.min_avg_views)} views de mediana`, "Pago por vídeo verificado", `Cobro gratis a ${commissions.payout_wait_days} días`];
  const fee = Number(commissions.creator_fee_pct) || 0;
  const cpm = Number(pricing.cpm_eur) || 1;
  const exampleViews = Math.max(minimum.min_avg_views, 10_000);
  const examplePrice = Math.max(pricing.min_eur, Math.round((exampleViews / 1000) * cpm));
  const accentWord = hero.words[0] ?? "";

  return (
    <>
      <GoodbyeNotice />

      {/* Hero: sin animación de aparición en el texto (es lo primero que se pinta y se ve sin JavaScript). */}
      <section className="relative overflow-hidden">
        <div aria-hidden className="r-dots absolute inset-0" />
        <div aria-hidden className="r-glow absolute inset-0" />
        <Equalizer className="pointer-events-none absolute inset-x-0 bottom-0 h-[34%] opacity-70 [mask-image:linear-gradient(to_top,black,transparent)] sm:h-[42%]" />
        <Container className="relative pb-28 pt-14 sm:pb-40 sm:pt-24">
          <Kicker>{hero.eyebrow || "Marketplace de creadores para música"}</Kicker>
          <h1 className="mt-7 max-w-5xl text-[3.2rem] sm:text-[5.5rem] lg:text-[7rem]">
            {hero.title}
            {accentWord && (
              <>
                <br />
                <em className="r-accent">{accentWord.replace(/\.?$/, ".")}</em>
              </>
            )}
          </h1>
          {hero.subtitle && <p className="mt-8 max-w-2xl text-lg leading-relaxed text-muted sm:text-xl">{hero.subtitle}</p>}
          <div className="mt-10 flex flex-wrap gap-3">
            <SiteLink href={hero.primary_href} className="btn-primary btn-lg">
              {hero.primary_label} <Arrow dir="up-right" />
            </SiteLink>
            {hero.secondary_label && hero.secondary_href && (
              <SiteLink href={hero.secondary_href} className="btn-secondary btn-lg">
                {hero.secondary_label} <Arrow dir="down" />
              </SiteLink>
            )}
          </div>
          <p className="r-mono mt-8 text-[11px] leading-relaxed text-muted">{(proof.length ? proof : rules).join(" · ")}</p>
        </Container>
      </section>

      {/* Siempre incluido */}
      <section className="r-rule">
        <Container className="flex flex-col gap-5 py-8 lg:flex-row lg:items-center lg:gap-10">
          <p className="r-mono shrink-0 text-[11px] text-brand-ink">En cada campaña</p>
          <ul className="flex flex-wrap gap-2.5">
            {["Creadores con cara y audiencia real", "Vídeos verificados uno a uno", "Presupuesto cerrado", `Bolsa de premios del ${formatPct(commissions.prize_pool_pct)}`, "Sin exclusividad"].map((t) => (
              <li key={t} className="r-chip">
                {t}
              </li>
            ))}
          </ul>
        </Container>
      </section>

      {/* 01 · Para quién */}
      <Section n={1} eyebrow="Para quién es" title="Dos lados," accent="un mismo ritmo." intro="Artistas y sellos que quieren su canción en cuentas reales, y creadores con audiencia propia que quieren cobrar por lo que ya hacen.">
        <div className="grid gap-4 lg:grid-cols-2">
          {[
            {
              tag: "Artistas, sellos y managers",
              title: "Tu canción en decenas de cuentas reales.",
              points: ["Pones el presupuesto de la campaña: lo que ves es lo que pagas.", "Eliges a los creadores por sus métricas, o lo hacemos por ti.", "Solo se pagan los vídeos publicados que cumplen tu brief.", `El ${formatPct(commissions.prize_pool_pct)} premia a los 3 vídeos que más rinden.`],
              href: "/artistas",
              cta: "Lanzar una campaña",
            },
            {
              tag: "Creadores de contenido",
              title: "Cobra por vídeo, haga las views que haga.",
              points: [`Tu precio sale de tus views: ${formatEur(cpm, cpm % 1 ? 2 : 0)} por cada 1.000 de mediana.`, "Propones en las campañas que te encajan, sin exclusividad.", `Recibes tu precio menos un ${formatPct(fee)} de comisión.`, `Cobro gratis a los ${commissions.payout_wait_days} días, por PayPal o transferencia.`],
              href: "/creadores",
              cta: "Crear mi perfil",
            },
          ].map((c, i) => (
            <article key={c.tag} className="r-card r-card-hover flex flex-col p-7 sm:p-10" data-reveal data-reveal-delay={String(i * 100)}>
              <p className="r-mono text-[11px] text-brand-ink">{c.tag}</p>
              <h3 className="mt-6 text-3xl leading-tight sm:text-4xl">{c.title}</h3>
              <ul className="mt-8 space-y-4 border-t border-[var(--rule)] pt-6">
                {c.points.map((p) => (
                  <li key={p} className="flex gap-3 text-base leading-relaxed text-muted sm:text-[17px]">
                    <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-[1px] bg-brand" aria-hidden />
                    {p}
                  </li>
                ))}
              </ul>
              <Link href={c.href} className="mt-10 inline-flex items-center gap-2 self-start font-semibold text-foreground hover:text-brand-ink">
                {c.cta} <Arrow />
              </Link>
            </article>
          ))}
        </div>
      </Section>

      {/* 02 · Cómo funciona (Admin → Web → Pasos) */}
      {steps.enabled && steps.steps.length > 0 && (
        <Section n={2} id="como-funciona" eyebrow={steps.eyebrow || "Cómo funciona"} title={steps.title} accent={steps.highlight} intro={<>Del brief al cobro, cada paso queda registrado en la plataforma. <Link href="/como-funciona" className="text-foreground underline decoration-brand underline-offset-4">Ver el proceso completo</Link>.</>}>
          <NumberedRows items={steps.steps.map((s) => ({ title: s.title, text: s.text }))} />
          {steps.cta_label && steps.cta_href && (
            <div className="mt-10" data-reveal>
              <SiteLink href={steps.cta_href} className="btn-primary btn-lg">
                {steps.cta_label} <Arrow />
              </SiteLink>
            </div>
          )}
        </Section>
      )}

      {/* 03 · El dinero, claro */}
      <Section n={3} eyebrow="El dinero" title="Cuentas claras," accent="sin letra pequeña." intro="Las mismas cifras que verás en tu panel. Sin cuotas de alta ni exclusividad.">
        <div className="grid gap-4 lg:grid-cols-3">
          {[
            { tag: "Si eres artista", big: formatEur(1500), small: "de presupuesto → ves 1.500 €", text: "Pones el total de tu campaña y trabajas con esa cifra. Creadores, verificación de cada vídeo y premios: todo incluido." },
            { tag: "Precio del creador", big: formatInt(exampleViews), small: `views de mediana → ${formatEur(examplePrice)} por vídeo`, text: `${formatEur(cpm, cpm % 1 ? 2 : 0)} por cada 1.000 views de mediana de los últimos 6 meses. En cada campaña, el creador propone entre la mitad y el doble.` },
            { tag: "Lo que recibe el creador", big: formatEur(100 - fee), small: `de cada 100 € que propone (comisión del ${formatPct(fee)})`, text: `Lo ve antes de enviar su propuesta. Cobra gratis a los ${commissions.payout_wait_days} días o al momento con un ${formatPct(commissions.early_payout_pct)} de gestión.` },
          ].map((c, i) => (
            <article key={c.tag} className="r-card flex flex-col p-7" data-reveal data-reveal-delay={String(i * 90)}>
              <p className="r-mono text-[11px] text-brand-ink">{c.tag}</p>
              <p className="font-display mt-8 whitespace-nowrap text-5xl font-semibold tracking-tight">{c.big}</p>
              <p className="r-mono mt-3 text-[11px] text-muted">{c.small}</p>
              <p className="mt-8 border-t border-[var(--rule)] pt-5 text-base leading-relaxed text-muted">{c.text}</p>
            </article>
          ))}
        </div>
        <div className="mt-8 flex flex-wrap gap-3" data-reveal>
          <Link href="/precios" className="btn-secondary">
            Calcular mi campaña <Arrow />
          </Link>
        </div>
      </Section>

      {/* Historias y testimonios: solo con contenido real (Admin → Web). */}
      {stories.enabled && stories.cards.length > 0 && <Stories content={stories} />}
      {testimonials.enabled && testimonials.items.length > 0 && (
        <Section n={stories.enabled && stories.cards.length > 0 ? 5 : 4} eyebrow={testimonials.eyebrow || "Opiniones"} title={testimonials.title}>
          <Testimonials items={testimonials.items} />
        </Section>
      )}

      {/* Preguntas frecuentes */}
      {faqItems.length > 0 && (
        <section id="faq" className="r-rule scroll-mt-20 py-16 sm:py-24">
          <Container>
            <Faq items={faqItems} eyebrow={faq.eyebrow} title={faq.title} highlight={faq.highlight} />
          </Container>
        </section>
      )}

      {/* Cierre */}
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
