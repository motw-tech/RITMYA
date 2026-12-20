import { MiniMarkdown } from "@/components/site/MiniMarkdown";
import { fillVars, getCommissions, getCreatorMinimum, getLegal, getNav, getPageMeta, getPanelContent, LEGAL_SECTIONS } from "@/lib/config";
import { formatMoney } from "@/lib/pricing";
import { LEGAL_DEFAULTS } from "@/lib/legal-defaults";
import { formatPct } from "@/lib/format";
import { getCampaignFlow } from "@/lib/campaign-settings";

const num = (n: number) => formatPct(n).replace(" %", "");

/**
 * Textos legales (Admin → Web → Legal) con las variables rellenas: los usa /legal en la web pública y /app/legal dentro
 * de la app (sin la cabecera ni el pie de la web; revisión de la app, 11/12/2026).
 */
export async function legalContent() {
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
    // LEG-05: los tramos de referidos, de Parámetros (antes «5 primeros», «3 primeras campañas» y los meses iban fijos).
    referidos_creador_n: num(commissions.referral_creator_first_n),
    referidos_creador_desde: num(commissions.referral_creator_first_n + 1),
    referidos_creador_campanas: num(commissions.referral_creator_campaigns),
    referidos_creador_top_campanas: num(commissions.referral_creator_top_campaigns),
    referidos_artista_meses_1: num(commissions.referral_artist_months_1),
    referidos_artista_desde_2: num(commissions.referral_artist_months_1 + 1),
    referidos_artista_meses_2: num(commissions.referral_artist_months_2),
    referidos_artista_desde_3: num(commissions.referral_artist_months_2 + 1),
    referidos_artista_meses_3: num(commissions.referral_artist_months_3),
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
  return { legal, meta, holder, holderMissing, updated, vars };
}

/** Las secciones (#aviso, #privacidad, #cookies, #terminos, #terminos-artistas), cada una con su ancla. */
export function LegalSections({ content: { legal, holder, holderMissing, vars } }: { content: Awaited<ReturnType<typeof legalContent>> }) {
  return (
    <>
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
    </>
  );
}
