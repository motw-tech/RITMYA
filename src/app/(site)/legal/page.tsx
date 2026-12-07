import type { Metadata } from "next";
import { Container, Hero } from "@/components/site/ui";
import { MiniMarkdown } from "@/components/site/MiniMarkdown";
import { fillVars, getCommissions, getCreatorMinimum, getLegal, getNav, getPageMeta, getPanelContent, LEGAL_SECTIONS } from "@/lib/config";
import { formatMoney } from "@/lib/pricing";
import { LEGAL_DEFAULTS } from "@/lib/legal-defaults";
import { formatPct } from "@/lib/format";
import { pageMetadata } from "@/lib/seo";
import { getCampaignFlow } from "@/lib/campaign-settings";

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata("legal", { title: "Legal", description: "Aviso legal, privacidad, cookies y términos de Ritmya.", path: "/legal" });
}

const num = (n: number) => formatPct(n).replace(" %", "");

/*
  Textos legales editables en Admin → Web → Legal (datos del titular como campos y cada sección en markdown sencillo).
  Los datos del titular que falten no se muestran (nunca corchetes ni huecos); si faltan nombre o NIF, la página lo
  dice («Datos del titular pendientes de completar») y el editor y la salud del sistema avisan de lo pendiente.
  Las comisiones salen de Parámetros. Secciones con ancla: #aviso, #privacidad, #cookies, #terminos, #terminos-artistas.
*/
export default async function LegalPage() {
  const [legal, nav, commissions, meta, panel, minimum, flow] = await Promise.all([getLegal(), getNav(), getCommissions(), getPageMeta("legal"), getPanelContent(), getCreatorMinimum(), getCampaignFlow()]);
  const email = legal.holder_email || nav.footer_email;
  const vars = {
    titular: legal.holder_name || "El titular de este sitio web (datos pendientes de completar)",
    email: email || "el email de contacto de esta web",
    comision_servicio: num(commissions.artist_pct),
    // {comision_creador}: comisión que se descuenta al creador de cada vídeo (11/11/2026).
    comision_creador: num(commissions.creator_fee_pct),
    // {comision_retirada}: % de cobro anticipado (el nombre se conserva por los textos guardados); {plazo_cobro}: días sin comisión.
    comision_retirada: num(commissions.early_payout_pct),
    plazo_cobro: num(commissions.payout_wait_days),
    // Cobros del 17/11/2026: mínimo del cobro anticipado y comisión por cobro a un banco que no es Revolut («2,50 €»).
    cobro_anticipado_minimo: formatMoney(Math.round(commissions.early_payout_min_eur * 100)),
    comision_banco: formatMoney(Math.round(commissions.bank_transfer_fee_eur * 100)),
    // Referidos (12/11/2026). Los nombres antiguos siguen funcionando en textos ya escritos.
    referidos_primera: num(commissions.referral_creator_pct),
    referidos_vida: num(commissions.referral_creator_top_pct),
    referidos_creador: num(commissions.referral_creator_pct),
    referidos_creador_top: num(commissions.referral_creator_top_pct),
    referidos_artista_1: num(commissions.referral_artist_pct_1),
    referidos_artista_2: num(commissions.referral_artist_pct_2),
    referidos_artista_3: num(commissions.referral_artist_pct_3),
    // {bonus_bolsa}: % de la bolsa de cada campaña reservado para premios (el nombre se conserva por los textos guardados).
    bonus_bolsa: num(commissions.prize_pool_pct),
    premio_1: num(commissions.prize_first_pct),
    premio_2: num(commissions.prize_second_pct),
    premio_3: num(commissions.prize_third_pct),
    // {premio_minimo}: cuántas veces su media tiene que hacer un vídeo para entrar en el ranking de premios (×1,1).
    premio_minimo: num(flow.prize_min_ratio),
    // Mínimo de cobro real (Admin → Panel de creador), con su formato: «25 €».
    cobro_minimo: formatMoney(Math.round(panel.payout_min_eur * 100)),
    // Tope de la bolsa de premios (Parámetros) y las mismas variables que la home (auditoría 15/11/2026).
    tope_premios: Number(commissions.prize_pool_max_eur) > 0 ? formatMoney(Math.round(Number(commissions.prize_pool_max_eur) * 100)) : "lo que dé ese %",
    cobro_100: num(100 - commissions.creator_fee_pct),
    minimo_seguidores: minimum.min_followers.toLocaleString("es-ES"),
    minimo_views: minimum.min_avg_views.toLocaleString("es-ES"),
  };
  const holder = [
    ["Titular", legal.holder_name],
    ["NIF", legal.holder_nif],
    ["Domicilio", legal.holder_address],
    ["Datos registrales", legal.holder_registry],
    ["Email", email],
    ["Delegado de protección de datos", legal.dpo_email],
  ].filter(([, v]) => v);
  // Sin nombre o NIF del titular el aviso legal está incompleto: se dice claramente en vez de disimular el hueco.
  const holderMissing = !legal.holder_name?.trim() || !legal.holder_nif?.trim();
  const updated = new Date(`${legal.updated_at}T12:00:00Z`).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
  return (
    <>
      <Hero eyebrow={meta.eyebrow || "Legal"} title={meta.title || "Aviso legal, privacidad y términos."} intro={meta.intro || undefined} />
      <Container className="r-rule grid gap-10 py-14 lg:grid-cols-12">
        <aside className="lg:col-span-3">
          <div className="lg:sticky lg:top-28">
            <p className="r-mono text-[11px] text-muted">Última actualización · {updated}</p>
            <nav aria-label="Secciones" className="mt-6 flex flex-col gap-1 border-l border-[var(--rule)]">
              {LEGAL_SECTIONS.map((s, i) => (
                <a key={s.id} href={`#${s.id}`} className="-ml-px flex gap-3 border-l border-transparent py-1.5 pl-4 text-[15px] text-muted hover:border-brand hover:text-foreground">
                  <span className="r-mono pt-0.5 text-[10px] text-brand-ink">{String(i + 1).padStart(2, "0")}</span>
                  {s.title}
                </a>
              ))}
            </nav>
          </div>
        </aside>
        <div className="min-w-0 max-w-3xl text-muted [overflow-wrap:anywhere] lg:col-span-9 [&_h2]:mt-12 [&_h2]:first:mt-0 [&_h2]:scroll-mt-20 [&_h2]:text-2xl [&_h2]:font-bold [&_h2]:text-foreground [&_h3]:mt-6 [&_h3]:text-lg [&_h3]:font-semibold [&_h3]:text-foreground [&_p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
        {LEGAL_SECTIONS.map((s) => (
          <section key={s.id} aria-labelledby={s.id}>
            <h2 id={s.id}>{s.title}</h2>
            {s.id === "aviso" && holderMissing && <p role="note" className="font-semibold text-foreground">Datos del titular pendientes de completar.</p>}
            {s.id === "aviso" && holder.length > 0 && (
              <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)]">
                {holder.map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="font-semibold text-foreground">{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            )}
            <MiniMarkdown text={fillVars(legal.sections[s.id] || LEGAL_DEFAULTS[s.id], vars)} />
          </section>
        ))}
        </div>
      </Container>
    </>
  );
}
