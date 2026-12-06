import type { Metadata } from "next";
import Link from "next/link";
import { Arrow, Container, CtaBand, Faq, Kicker, NumberedRows, Section, SiteLink } from "@/components/site/ui";
import { Equalizer } from "@/components/site/Equalizer";
import { Testimonials } from "@/components/site/Testimonials";
import { Stories } from "@/components/site/Stories";
import { GoodbyeNotice } from "@/components/site/GoodbyeNotice";
import { StepTabs } from "@/components/site/StepTabs";
import { fillVars, getClosing, getCommissions, getCreatorMinimum, getFaq, getHero, getHomeStats, getSteps, getStories, getTestimonials } from "@/lib/config";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { formatCompact, formatEur, formatInt, formatPct } from "@/lib/format";
import { ARTIST_MAX_CPM_EUR } from "@/lib/site-content";
import { HOME_DESCRIPTION, HOME_KEYWORDS, homeTitle, jsonLd, pageMetadata } from "@/lib/seo";
import { createAdminClient } from "@/lib/supabase/admin";

export async function generateMetadata(): Promise<Metadata> {
  // SEO de la home para influencers (auditoría de Joan, 05/12/2026): título, descripción y palabras clave propios.
  return pageMetadata("home", { title: await homeTitle(), absoluteTitle: true, description: HOME_DESCRIPTION, keywords: HOME_KEYWORDS, path: "/" });
}

/** Campañas abiertas ahora mismo (franja del hero: «+N campañas activas»). Sin dato, no se enseña. */
async function activeCampaigns(): Promise<number> {
  try {
    const { count, error } = await createAdminClient().from("campaigns").select("id", { count: "exact", head: true }).in("status", ["approved", "active"]);
    return error ? 0 : (count ?? 0);
  } catch {
    return 0;
  }
}

const money = (eur: number) => formatEur(eur, eur % 1 ? 2 : 0);

/*
  Portada (textos de Joan del 05/12/2026: la home es para influencers, con una pestaña y una tarjeta para artistas).
  Editables desde Admin → Web: hero (titular, entradilla y botones), pasos de influencers, historias, testimonios,
  preguntas frecuentes y cierre. Las cifras (comisiones, plazos, premios, referidos) salen de Parámetros.
*/
export default async function HomePage() {
  const [stats, faq, testimonials, hero, steps, stories, closing, commissions, minimum, flow, active] = await Promise.all([
    getHomeStats(),
    getFaq(),
    getTestimonials(),
    getHero(),
    getSteps(),
    getStories(),
    getClosing(),
    getCommissions(),
    getCreatorMinimum(),
    getCampaignFlow(),
    activeCampaigns(),
  ]);
  const vars = {
    comision_retirada: formatPct(commissions.early_payout_pct).replace(" %", ""),
    plazo_cobro: String(commissions.payout_wait_days),
    cobro_anticipado_minimo: money(commissions.early_payout_min_eur),
    comision_banco: money(commissions.bank_transfer_fee_eur),
    comision_servicio: formatPct(commissions.artist_pct).replace(" %", ""),
    comision_creador: formatPct(commissions.creator_fee_pct).replace(" %", ""),
    cobro_100: formatPct(100 - commissions.creator_fee_pct).replace(" %", ""),
    minimo_seguidores: formatInt(minimum.min_followers),
    minimo_views: formatInt(minimum.min_avg_views),
    cpm_maximo: money(ARTIST_MAX_CPM_EUR),
    plazo_respuesta: String(flow.counter_hours),
    plazo_publicar: String(flow.publish_days * 24),
    plazo_revision: String(flow.review_hours),
  };
  const faqItems = faq.enabled ? faq.items.map((f) => ({ q: f.q, a: fillVars(f.a, vars) })) : [];
  const faqLd = faqItems.length
    ? { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faqItems.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) }
    : null;

  // Franja bajo los botones: cifras reales si las hay; si no, las reglas del juego.
  const proof = [
    stats.creators > 0 && `${formatInt(stats.creators)} influencers`,
    stats.videos > 0 && `${formatInt(stats.videos)} vídeos publicados`,
    stats.views > 0 && `${formatCompact(stats.views)} views`,
  ].filter(Boolean) as string[];
  const rules = [active > 0 && `+${formatInt(active)} campañas activas`, "Tú pones el precio", `Retiro gratis a ${commissions.payout_wait_days} días`].filter(Boolean) as string[];
  const accentWord = hero.words[0] ?? "";
  const pool = formatPct(commissions.prize_pool_pct);
  const poolMax = Number(commissions.prize_pool_max_eur) > 0 ? ` (hasta ${Number(commissions.prize_pool_max_eur).toLocaleString("es-ES")} €)` : "";
  const pct = (n: number) => formatPct(n);

  // Pestaña Artistas: los 6 pasos con los plazos de Parámetros (sin «tope máximo de fee»).
  const artistSteps = [
    { title: "Crea tu campaña", text: "Pon el sound de TikTok, el brief y el presupuesto. La revisamos y la publicamos para los influencers." },
    { title: "Recibe propuestas", text: "Cada influencer te propone su precio dentro del rango que le asignamos según su alcance y su engagement." },
    { title: "Decide a quién pagas", text: `Aceptas, haces una contraoferta o rechazas: tú decides a qué influencer pagas y cuánto. Tienen ${flow.counter_hours} h para responder a una contraoferta.` },
    { title: "Publican con tu canción", text: `Cada influencer tiene ${flow.publish_days * 24} h para publicar su vídeo y pegar el enlace. Comprobamos que es de su cuenta.` },
    { title: "Apruebas cada vídeo", text: `Tienes ${flow.review_hours} h para aprobarlo o pedir cambios. Tu dinero no sale hasta que apruebas el vídeo.` },
    { title: "Mide y premia", text: `Sigue los resultados en tu panel. El ${pool} premia a los 3 vídeos que más rinden; lo que no se gasta vuelve a tu saldo.` },
  ];

  return (
    <>
      <GoodbyeNotice />

      {/* Hero: sin animación de aparición en el texto (es lo primero que se pinta y se ve sin JavaScript). */}
      <section className="relative overflow-hidden">
        <div aria-hidden className="r-dots absolute inset-0" />
        <div aria-hidden className="r-glow absolute inset-0" />
        <Equalizer className="pointer-events-none absolute inset-x-0 bottom-0 h-[34%] opacity-70 [mask-image:linear-gradient(to_top,black,transparent)] sm:h-[42%]" />
        <Container className="relative pb-28 pt-14 sm:pb-40 sm:pt-24">
          <Kicker>{hero.eyebrow || "Gana dinero haciendo campañas de audio en TikTok"}</Kicker>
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
                {hero.secondary_label} <Arrow />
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
            {["Influencers con cara y audiencia real", "Precio según tu alcance", `Premio para los 3 vídeos que más rinden: bolsa del ${pool}${poolMax}`, "Sin exclusividad"].map((t) => (
              <li key={t} className="r-chip">
                {t}
              </li>
            ))}
          </ul>
        </Container>
      </section>

      {/* 01 · Para quién (la tarjeta de influencers primero: la home es para ellos) */}
      <Section n={1} eyebrow="Para quién es" title="Meritocracia" accent="por los dos lados." intro="Artistas que quieren su canción en cuentas reales sin pagar de más, e influencers que quieren cobrar lo que se merecen por lo que ya hacen.">
        <div className="grid gap-4 lg:grid-cols-2">
          {[
            {
              tag: "Influencers",
              title: "Ahora tú decides cuánto ganas por tus TikToks.",
              points: ["Tu precio va según tu alcance: si tu alcance sube, cobras más.", "Pones tu precio y ves desde el principio cuánto vas a recibir.", `Retira cuando quieras: gratis a los ${commissions.payout_wait_days} días o con un ${pct(commissions.early_payout_pct)} antes.`],
              href: "/registro",
              cta: "Empezar a cobrar",
            },
            {
              tag: "Artistas, sellos y managers",
              title: "Agiliza tus campañas y deja de pagar de más.",
              points: ["Tú decides a qué influencer quieres pagar y cuánto quieres pagarle a cada uno.", `CPM máximo estimado de ${money(ARTIST_MAX_CPM_EUR)}.`, "Tu dinero no sale hasta que apruebas el vídeo.", `El ${pool} premia a los 3 vídeos que más rinden.`],
              href: "/artistas",
              cta: "Lanzar mi campaña",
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

      {/* 02 · Cómo funciona: pestañas Influencers (Admin → Web → Pasos) y Artistas, con los plazos a la vista */}
      {steps.enabled && steps.steps.length > 0 && (
        <Section n={2} id="como-funciona" eyebrow={steps.eyebrow || "Cómo funciona"} title={steps.title} accent={steps.highlight} intro={<>{`${vars.plazo_respuesta} h para responder, ${vars.plazo_publicar} h para publicar. `}<Link href="/como-funciona" className="text-foreground underline decoration-brand underline-offset-4">Ver el proceso completo</Link>.</>}>
          <StepTabs
            tabs={[
              { label: "Influencers", content: <NumberedRows items={steps.steps.map((s) => ({ title: s.title, text: fillVars(s.text, vars) }))} /> },
              { label: "Artistas", content: <NumberedRows items={artistSteps} /> },
            ]}
          />
          {steps.cta_label && steps.cta_href && (
            <div className="mt-10" data-reveal>
              <SiteLink href={steps.cta_href} className="btn-primary btn-lg">
                {steps.cta_label} <Arrow />
              </SiteLink>
            </div>
          )}
        </Section>
      )}

      {/* 03 · Invita y gana (referidos de influencers, de Parámetros) */}
      <Section
        n={3}
        id="invita"
        eyebrow="Invita y gana · Por tiempo limitado"
        title="Invita a tus amigos"
        accent="y gana con sus campañas."
        intro={`${pct(commissions.referral_creator_pct)} de sus ${commissions.referral_creator_campaigns} primeras campañas con tus ${commissions.referral_creator_first_n} primeros amigos; ${pct(commissions.referral_creator_top_pct)} a partir del ${commissions.referral_creator_first_n + 1}.º. Lo pagamos nosotros: a tu amigo no se le quita nada.`}
      >
        <SiteLink href="/registro" className="btn-secondary btn-lg">
          Consigue tu enlace <Arrow />
        </SiteLink>
      </Section>

      {/* 04 · Retira tu dinero */}
      <Section
        n={4}
        id="retira"
        eyebrow="Retiradas"
        title="Retira tu dinero"
        accent="cuando quieras."
        intro={`Entero a los ${commissions.payout_wait_days} días o con un ${pct(commissions.early_payout_pct)} si lo quieres antes. A Revolut, gratis; a otro banco, ${money(commissions.bank_transfer_fee_eur)}.`}
      />

      {/* Historias y testimonios: solo con contenido real (Admin → Web). */}
      {stories.enabled && stories.cards.length > 0 && <Stories content={stories} />}
      {testimonials.enabled && testimonials.items.length > 0 && (
        <Section n={5} eyebrow={testimonials.eyebrow || "Opiniones"} title={testimonials.title}>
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
