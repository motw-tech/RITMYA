import type { Metadata } from "next";
import Link from "next/link";
import { Arrow, CtaBand, Features, Hero, Section } from "@/components/site/ui";
import { getCommissions, getPageMeta, getPricingParams } from "@/lib/config";
import { formatEur, formatInt, formatPct } from "@/lib/format";
import { estimateCampaign } from "@/lib/site-economics";
import { prizeSplit } from "@/lib/prizes";
import { ARTISTS_DESCRIPTION, ARTISTS_KEYWORDS, pageMetadata } from "@/lib/seo";
import { ARTIST_MAX_CPM_EUR } from "@/lib/site-content";

export async function generateMetadata(): Promise<Metadata> {
  // SEO de la página de artistas (auditoría de Joan, 05/12/2026): la home es para influencers y esta, para artistas.
  return pageMetadata("artistas", {
    title: `Campañas de música en TikTok con CPM máximo estimado de ${cpmText} · RITMYA`,
    absoluteTitle: true,
    description: ARTISTS_DESCRIPTION,
    keywords: ARTISTS_KEYWORDS,
    path: "/artistas",
  });
}

const cpmText = formatEur(ARTIST_MAX_CPM_EUR, ARTIST_MAX_CPM_EUR % 1 ? 2 : 0);

/** Supuestos del ejemplo: los mismos que la calculadora de /precios al abrirla. */
const EXAMPLE_BUDGET = 1500;
const EXAMPLE_PRICE = 80;

export default async function ArtistasPage() {
  const [commissions, pricing, meta] = await Promise.all([getCommissions(), getPricingParams(), getPageMeta("artistas")]);
  const e = estimateCampaign(EXAMPLE_BUDGET, commissions.artist_pct, EXAMPLE_PRICE, pricing.cpm_eur, { poolPct: commissions.prize_pool_pct, split: prizeSplit(commissions), maxEur: commissions.prize_pool_max_eur });
  return (
    <>
      <Hero
        eyebrow={meta.eyebrow || "Para artistas y sellos"}
        title={meta.title || "Agiliza tus campañas y deja de pagar de más."}
        intro={meta.intro || `Lanza tu canción con influencers reales. Tú decides a quién pagas y cuánto. Solo pagas los vídeos que apruebas. CPM máximo estimado de ${cpmText}.`}
      >
        <Link href="/registro?tipo=artista" className="btn-primary btn-lg">
          Lanzar mi campaña <Arrow dir="up-right" />
        </Link>
        <Link href="/precios" className="btn-secondary btn-lg">
          Ver precios
        </Link>
      </Hero>

      <Section n={1} eyebrow="Qué recibes" title="Meritocracia," accent="por los dos lados." intro="A cada influencer le asignamos un precio según su alcance y su engagement: tú no pagas de más y él no cobra de menos. Tú pones la canción, el brief y el presupuesto.">
        <Features
          items={[
            { title: "Influencers con cara", text: "Audiencia propia, no cuentas de edits. Ves sus métricas reales y un resumen de su contenido antes de aceptar su propuesta." },
            { title: "Tú decides a quién pagas", text: "Tú decides a qué influencer quieres pagar y cuánto quieres pagarle a cada uno: aceptas su precio, haces una contraoferta o rechazas." },
            { title: "Tu dinero no sale hasta que apruebas", text: "Cada influencer publica su vídeo siguiendo tu brief y pega el enlace. Comprobamos que es de su cuenta; solo se descuenta cuando apruebas el vídeo, al precio que viste en la propuesta." },
            { title: `CPM máximo estimado de ${cpmText}`, text: "Los rangos de precio van según el alcance de cada perfil, así que no pagas de más. Un perfil con muchas visitas puede pedir lo que vale." },
            { title: "Todo en tu panel", text: "Propuestas, influencers dentro, vídeos, lo que queda y lo comprometido de cada campaña, en una pantalla y con tu equipo." },
            { title: "Bolsa de premios", text: `El ${formatPct(commissions.prize_pool_pct)} de cada campaña${Number(commissions.prize_pool_max_eur) > 0 ? ` (hasta ${Number(commissions.prize_pool_max_eur).toLocaleString("es-ES")} € por campaña)` : ""} premia a los 3 vídeos que más rinden frente a la media de su influencer (${formatPct(commissions.prize_first_pct)}, ${formatPct(commissions.prize_second_pct)} y ${formatPct(commissions.prize_third_pct)}). Lo que no se adjudique vuelve a tu saldo.` },
          ]}
        />
      </Section>

      <Section n={2} eyebrow="Cómo se forma el precio" title={`Ejemplo con`} accent={`${formatEur(EXAMPLE_BUDGET)}.`} intro="Misma cuenta que la calculadora de precios. Las views dependen de los influencers que aceptes.">
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="r-card p-7 lg:col-span-7 sm:p-9" data-reveal>
            <table className="w-full">
              <caption className="sr-only">Ejemplo de campaña de {formatEur(EXAMPLE_BUDGET)}</caption>
              <tbody>
                {[
                  ["Presupuesto, todo incluido", formatEur(e.budgetEur), true],
                  ...(e.prizeReservedEur > 0 ? [["Premios para los 3 mejores vídeos", formatEur(e.prizeReservedEur), false] as const] : []),
                  [`Vídeos a ${formatEur(EXAMPLE_PRICE)}`, `~${formatInt(e.videos)}`, true],
                  ["Views estimadas", `~${formatInt(e.views)}`, false],
                ].map(([k, v, strong]) => (
                  <tr key={String(k)} className="border-b border-[var(--rule)] last:border-0">
                    <th scope="row" className="r-mono py-4 text-left text-[11px] font-normal text-muted">{k}</th>
                    <td className={`font-display py-4 text-right tracking-tight ${strong ? "text-3xl font-semibold" : "text-xl"}`}>{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid gap-4 lg:col-span-5">
            {[
              ["Frente al clipping", "Cientos de clips anónimos a CPM. Barato por view, pero sin cara, sin control del contenido y sin audiencia que siga al creador."],
              ["Frente a una agencia", "Mismo tipo de influencers, pero con el precio de cada uno a la vista, sin mínimos de agencia y con todo el proceso en una pantalla."],
            ].map(([t, x], i) => (
              <div key={t} className="r-card p-7" data-reveal data-reveal-delay={String(100 + i * 80)}>
                <p className="r-mono text-[11px] text-brand-ink">{t}</p>
                <p className="mt-4 text-base leading-relaxed text-muted">{x}</p>
              </div>
            ))}
          </div>
        </div>
      </Section>

      <Section n={3} id="invita" eyebrow="Invita y gana" title="Trae a otros artistas" accent="y gana con sus campañas." intro={`Con tu enlace de «Invita y gana», te abonamos en tu saldo un ${formatPct(commissions.referral_artist_pct_1)} de lo que ingrese la cuenta que traigas en sus ${commissions.referral_artist_months_1} primeros meses, un ${formatPct(commissions.referral_artist_pct_2)} hasta el mes ${commissions.referral_artist_months_2} y un ${formatPct(commissions.referral_artist_pct_3)} hasta el mes ${commissions.referral_artist_months_3}. Lo pagamos nosotros, no la cuenta invitada.`} />

      <Section n={4} id="retira" eyebrow="Tu saldo" title="Lo que no gastas" accent="sigue siendo tuyo." intro="Solo se descuentan los vídeos que apruebas y los premios. Lo que no se gasta en una campaña vuelve a tu saldo libre para la siguiente; si quieres que te lo devolvamos, escríbenos." />

      <CtaBand title="Lanza tu" accent="primera campaña." text="Crea tu cuenta de artista y envía tu campaña: la revisamos y la publicamos para los influencers." primary={{ href: "/registro?tipo=artista", label: "Lanzar mi campaña" }} secondary={{ href: "/contacto", label: "Soy un sello, quiero hablar" }} />
    </>
  );
}
