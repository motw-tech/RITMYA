import Link from "next/link";
import { Container, CtaBand, Faq, Section } from "@/components/site/ui";
import { RotatingWord } from "@/components/site/RotatingWord";
import { Testimonials } from "@/components/site/Testimonials";
import { PhoneFeed, type FeedItem } from "@/components/site/PhoneFeed";
import { Showcase } from "@/components/site/Showcase";
import { Steps } from "@/components/site/Steps";
import { Stories } from "@/components/site/Stories";
import { getFaq, getHero, getHeroVideos, getHomeStats, getShowcase, getSteps, getStories, getTestimonials } from "@/lib/config";
import { formatNumber } from "@/lib/pricing";

const defaultFeed: FeedItem[] = [
  { handle: "@creadora_lifestyle", caption: "Cuál creéis que es el tema del verano? Empiezo yo", sound: "Tu single · sonido original", likes: "2.878", comments: "20", shares: "175" },
  { handle: "@humor.diario", caption: "POV: te suena esta canción en el coche y no puedes parar", sound: "Tu single · sonido original", likes: "6.104", comments: "48", shares: "311" },
  { handle: "@baila.con.ana", caption: "Coreo fácil para el estribillo, apréndetela", sound: "Tu single · sonido original", likes: "1.902", comments: "12", shares: "96" },
  { handle: "@futbol.street", caption: "Golazo con la canción de fondo que no me quito de la cabeza", sound: "Tu single · sonido original", likes: "4.350", comments: "31", shares: "220" },
];


export default async function HomePage() {
  const [stats, faq, testimonials, heroVideos, hero, showcase, steps, stories] = await Promise.all([
    getHomeStats(),
    getFaq(),
    getTestimonials(),
    getHeroVideos(),
    getHero(),
    getShowcase(),
    getSteps(),
    getStories(),
  ]);
  const hasStats = stats.creators > 0 || stats.videos > 0 || stats.views > 0;

  return (
    <>
      {/* 1. Hero: texto + móvil con feed */}
      <section className="relative overflow-hidden bg-[radial-gradient(ellipse_at_top,rgba(255,90,54,.14),transparent_60%)] pt-10 pb-6 sm:pt-16 sm:pb-10">
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[.35] [background-image:radial-gradient(var(--border)_1px,transparent_1px)] [background-size:28px_28px]" />
        <div className="relative mx-auto max-w-[1380px] px-4 sm:px-6">
          <div className="grid items-center gap-10 md:grid-cols-[minmax(0,1fr)_auto] md:gap-12">
            <div>
              {hasStats ? (
                <p className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-4 py-2 text-base shadow-sm">
                  <span className="flex -space-x-1.5" aria-hidden>
                    {["bg-brand", "bg-accent", "bg-foreground"].map((c) => (
                      <span key={c} className={`h-5 w-5 rounded-full border-2 border-surface ${c}`} />
                    ))}
                  </span>
                  <span>
                    <strong>+{formatNumber(stats.creators)}</strong> creadores ya se han unido
                  </span>
                </p>
              ) : (
                hero.eyebrow && <p className="eyebrow text-sm sm:text-base">{hero.eyebrow}</p>
              )}
              <h1 className="mt-6 text-5xl font-bold leading-[1.02] tracking-tight sm:text-7xl lg:text-[5.6rem]">
                {hero.title}
                <br />
                {hero.words.length > 1 ? (
                  <RotatingWord className="text-brand" words={hero.words} interval={hero.word_interval_ms} />
                ) : (
                  <span className="text-brand">{hero.words[0]}</span>
                )}
              </h1>
              {hero.subtitle && <p className="mt-7 max-w-2xl text-xl text-muted sm:text-2xl sm:leading-snug">{hero.subtitle}</p>}
              <div className="mt-10 flex flex-wrap gap-4">
                <Link href={hero.primary_href} className="btn-primary btn-lg">
                  {hero.primary_label}
                </Link>
                {hero.secondary_label && (
                  <Link href={hero.secondary_href || "#"} className="btn-secondary btn-lg">
                    {hero.secondary_label}
                  </Link>
                )}
              </div>
            </div>
            <div className="flex justify-center pb-6 md:justify-end">
              <PhoneFeed items={heroVideos.length ? heroVideos : defaultFeed} interval={hero.phone_interval_ms} />
            </div>
          </div>
        </div>
      </section>

      {/* 2. Presentación grande (editable en Admin → Portada) */}
      <Showcase content={showcase} />

      {/* 3. Pasos (editable en Admin → Portada) */}
      <Steps content={steps} />

      {/* 4. Historias: resultados de campañas y reseñas (editable en Admin → Portada) */}
      <Stories content={stories} />

      {/* 5. Para artistas y sellos */}
      <Container>
        <div className="grid items-center gap-8 rounded-[var(--radius-card)] bg-foreground px-6 py-10 text-white sm:px-10 md:grid-cols-2">
          <div>
            <p className="eyebrow">Para artistas y sellos</p>
            <h2 className="mt-2 text-3xl font-bold sm:text-4xl">Tu canción en decenas de cuentas reales. Presupuesto cerrado.</h2>
            <p className="mt-3 text-white/75">Publicas un brief en diez minutos. Recibes una shortlist de creadores en 48 horas. Apruebas cada vídeo. Lo que no se gasta vuelve a tu saldo.</p>
          </div>
          <ul className="space-y-3 text-sm">
            {["Creadores con cara y audiencia propia; eliges tú", "Precio por creador y views esperadas, a la vista", "Verificación automática de sound, hashtag y 30 días publicado", "Informe con views a 7 y 30 días y CPM real"].map((t) => (
              <li key={t} className="flex items-start gap-3">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand text-[11px]" aria-hidden>✓</span>
                <span>{t}</span>
              </li>
            ))}
            <li className="pt-2">
              <Link href="/registro?rol=artista" className="btn-primary">
                Lanzar una campaña
              </Link>
            </li>
          </ul>
        </div>
      </Container>

      {/* 6. Testimonios */}
      {testimonials.length > 0 && (
        <Section eyebrow="Historias" title="Lo que cuentan creadores y artistas">
          <Testimonials items={testimonials} />
        </Section>
      )}

      {/* 7. FAQ */}
      <Section id="faq" eyebrow="Preguntas frecuentes" title="¿Qué necesitas saber?">
        <Faq items={faq} />
        <p className="mt-6 text-sm text-muted">
          ¿No encuentras tu respuesta?{" "}
          <Link href="/contacto" className="font-medium text-brand hover:underline">
            Contáctanos
          </Link>
        </p>
      </Section>

      {/* 8. Cierre */}
      <CtaBand
        title="Tu primera campaña empieza aquí"
        text="Registrarse como creador lleva tres minutos. Lanzar una campaña, diez."
        primary={{ href: "/registro?rol=creador", label: "Empezar a cobrar" }}
        secondary={{ href: "/registro?rol=artista", label: "Lanzar una campaña" }}
      />
    </>
  );
}
