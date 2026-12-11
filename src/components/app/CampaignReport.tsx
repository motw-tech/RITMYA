import Link from "next/link";
import { Logo, type LogoImage } from "@/components/Logo";
import { Icon } from "@/components/app/icons";
import { PrintReportButton } from "@/components/app/PrintReportButton";
import { SoundChart } from "@/components/app/SoundChart";
import type { SoundMissing, SoundReport } from "@/lib/sound-report";
import { CAMPAIGN_STATUS } from "@/lib/org-types";
import { toOrgGross, toOrgPrice } from "@/lib/economics";
import { cpmCents } from "@/lib/campaign-metrics";
import { videoCost } from "@/lib/campaign-metrics";
import { campaignReportKpis, reportInvestmentShownByVideo, reportVideoRows, viewsByPlatform, viewsByPublicationDay } from "@/lib/campaign-report";
import { platformLabel } from "@/lib/platforms";
import { prizeWaitText } from "@/lib/prizes";
import { formatMoney, formatNumber } from "@/lib/pricing";
import { formatDateEs, formatDateTimeEs } from "@/lib/dates";
import type { Campaign, CampaignVideo } from "@/lib/database.types";
import type { CampaignPrizeInfo } from "@/lib/prize-data";

/*
 * Estilos del informe: claro aunque el panel del artista sea oscuro (se redefinen los tokens de color dentro de
 * .rpt) y pensado para imprimir o guardar en PDF (A4, sin menús ni botones). Al imprimir se oculta todo lo que no es
 * el informe ni lo contiene, y los contenedores del panel (rejilla, márgenes, alturas) se aplanan.
 */
const REPORT_CSS = `
.rpt{--background:#fbf8f3;--surface:#ffffff;--foreground:#14213d;--muted:#5b6475;--border:#e6e1d8;--text-subtle:#5b6475;--text-dim:#5b6475;--brand-ink:#c7462a;--brand-soft:#ffe9e3;--ok:#15803d;--warn:#b45309;color-scheme:light;background:#ffffff;color:var(--foreground);-webkit-print-color-adjust:exact;print-color-adjust:exact}
.rpt-section{break-inside:avoid;page-break-inside:avoid}
.rpt tr{break-inside:avoid;page-break-inside:avoid}
.rpt thead{display:table-header-group}
@page{size:A4;margin:14mm 12mm}
@media print{
  html,body{background:#ffffff !important}
  body *:not(:has(.rpt)):not(.rpt):not(.rpt *){display:none !important}
  *:has(.rpt){display:block !important;position:static !important;margin:0 !important;padding:0 !important;border:0 !important;width:auto !important;max-width:none !important;min-height:0 !important;height:auto !important;overflow:visible !important;background:#ffffff !important;box-shadow:none !important}
  .rpt{border:0 !important;border-radius:0 !important;box-shadow:none !important;padding:0 !important;margin:0 !important;max-width:none !important}
  .rpt-noprint{display:none !important}
  .rpt a{color:inherit;text-decoration:none}
}
`;

type Video = CampaignVideo;

export interface CampaignReportProps {
  campaign: Campaign;
  orgName: string;
  /** % de servicio de la organización: los importes se enseñan en bruto, con él dentro (reunión del 06/11/2026). */
  servicePct: number | null | undefined;
  /** Todos los vídeos de la campaña (el informe se queda con los aprobados). */
  videos: Video[];
  /** Nombre visible de cada creador (user_id → display_name). */
  names: Record<string, string>;
  /** Bolsa de premios (null si la campaña no tiene; "error" si no se pudo leer). */
  prizes: CampaignPrizeInfo | null | "error";
  /** "org": solo importes en bruto. "admin": bruto y neto. */
  audience: "org" | "admin";
  logo: LogoImage;
  homeHref: string;
  backHref: string;
  /** Perfil de Spotify de la organización, si lo tiene. */
  spotifyUrl?: string | null;
  /** Días que se siguen las views desde la publicación (bonus_day). */
  measureDays?: number;
  /** Gráfica cruzada del audio (Chartex), o por qué no la hay. */
  sound?: SoundReport | SoundMissing | null;
}

const shortUrl = (u: string) => {
  const t = u.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
  return t.length > 48 ? `${t.slice(0, 47)}…` : t;
};

export function CampaignReport({ campaign: c, orgName, servicePct, videos, names, prizes, audience, logo, homeHref, backHref, spotifyUrl, measureDays = 30, sound = null }: CampaignReportProps) {
  const admin = audience === "admin";
  const pct = Number(servicePct) || 0;
  // Una sola regla para el artista (docs/precios-y-comisiones.md): todo con su % dentro, neto ÷ (1 − %): el presupuesto,
  // los precios de los vídeos y también los premios (62,50 € de bolsa al 20 % = 50 € para los creadores), como en Saldo
  // y facturas. Auditoría de Joan, 05/12/2026.
  const gross = (cents: number) => toOrgGross(cents, pct);
  const price = (cents: number) => toOrgPrice(cents, pct);
  /** Precio para la organización; debajo, el neto (admin) o lo que se lleva el creador (`creator`: premios). */
  const money = (cents: number | null | undefined, big = false, creator = false) =>
    cents == null ? (
      <>—</>
    ) : (
      <>
        {formatMoney(price(cents))}
        {creator && !admin && <span className={`block font-sans font-normal text-muted ${big ? "text-xs" : "text-[10px]"}`}>{formatMoney(cents)} para el creador</span>}
        {admin && <span className={`block font-sans font-normal text-muted ${big ? "text-xs" : "text-[10px]"}`}>neto {formatMoney(cents)}</span>}
      </>
    );

  const kpis = campaignReportKpis(videos, { prizesAwardedCents: c.prizes_settled_at ? c.prizes_awarded_cents : 0 });
  // Suma del bruto de cada vídeo (lo que el artista ve en cada fila), no el bruto del total (A14d).
  const investment = reportInvestmentShownByVideo(videos, kpis.prizesCents, pct);
  const shownInvestment = investment.total;
  const shownCpm = cpmCents(shownInvestment, kpis.views);
  const days = viewsByPublicationDay(videos);
  const platforms = viewsByPlatform(videos);
  const rows = reportVideoRows(videos);
  const maxDayViews = Math.max(1, ...days.map((d) => d.views));
  const st = CAMPAIGN_STATUS[c.status as keyof typeof CAMPAIGN_STATUS] ?? { label: c.status, light: "bg-border text-muted" };
  const closed = c.status === "finished" || c.status === "cancelled";
  const now = new Date();
  const name = (uid: string) => names[uid] ?? "Creador";

  const tiles: { label: string; value: React.ReactNode; hint?: string }[] = [
    { label: "Vídeos publicados", value: formatNumber(kpis.published), hint: `${kpis.approved} aprobado${kpis.approved === 1 ? "" : "s"}` },
    { label: "Creadores", value: formatNumber(kpis.creators), hint: "con vídeo aprobado" },
    { label: "Views totales", value: formatNumber(kpis.views), hint: "actuales, vídeos medidos" },
    ...(kpis.likes != null ? [{ label: "Likes", value: formatNumber(kpis.likes) }] : []),
    ...(kpis.comments != null ? [{ label: "Comentarios", value: formatNumber(kpis.comments) }] : []),
    ...(kpis.shares != null ? [{ label: "Compartidos", value: formatNumber(kpis.shares) }] : []),
    { label: "Inversión", value: <>{formatMoney(shownInvestment)}{admin && <span className="block font-sans text-xs font-normal text-muted">neto {formatMoney(kpis.investmentCents)}</span>}</>, hint: kpis.prizesCents ? `vídeos ${formatMoney(investment.videos)} + premios ${formatMoney(investment.prizes)}` : "pagado por los vídeos" },
    // El CPM solo en el informe del admin: el artista no lo ve (reglas del 14/11/2026).
    ...(admin ? [{ label: "CPM real", value: shownCpm == null ? "—" : formatMoney(shownCpm), hint: "inversión / views × 1.000" }] : []),
  ];

  const prizeTop =
    prizes && prizes !== "error"
      ? prizes.settledAt
        ? prizes.winners.slice(0, 3).map((w) => ({ rank: w.rank, name: w.name, views: w.views_7d, cents: w.amount_cents }))
        : prizes.standings.slice(0, 3).map((s) => ({ rank: s.rank, name: s.name, views: s.views, cents: s.prize_cents }))
      : [];

  return (
    <>
      <style>{REPORT_CSS}</style>
      <div className="rpt-noprint mb-4 flex flex-wrap items-center gap-3">
        <Link href={backHref} className="btn-ghost min-h-11 text-xs"><Icon name="arrow" size={14} className="rotate-180" /> Volver a la campaña</Link>
        {/* En la app no hay diálogo de impresión: «Descargar PDF» no hacía nada (revisión de la app, 11/12/2026). */}
        <span className="vz-web-only ml-auto text-xs text-muted">En el diálogo de impresión, elige «Guardar como PDF».</span>
        <span className="vz-web-only"><PrintReportButton /></span>
        <span className="ml-auto hidden text-xs text-muted [.vz-app_&]:inline">Para descargarlo en PDF, ábrelo en ritmya.com desde el ordenador.</span>
      </div>

      <article className="rpt mx-auto max-w-[980px] rounded-2xl border border-border p-4 shadow-sm sm:p-10" aria-label={`Informe de la campaña ${c.name}`}>
        {/* Cabecera con la marca */}
        <header className="rpt-section flex flex-wrap items-center justify-between gap-4 border-b-4 border-brand pb-4">
          <Logo href={homeHref} image={logo} />
          <div className="text-right">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-brand-ink">Informe de campaña</p>
            <p className="text-xs text-muted">Generado el {formatDateTimeEs(now)}</p>
          </div>
        </header>

        <section className="rpt-section mt-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="font-display text-3xl font-extrabold leading-tight">{c.name}</h1>
              {(c.artist_name || c.song_title) && <p className="mt-1 text-base font-semibold text-brand-ink">{[c.artist_name, c.song_title].filter(Boolean).join(" – ")}</p>}
              <p className="mt-1 text-sm text-muted">{orgName}</p>
            </div>
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${st.light}`}>{st.label}</span>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div><dt className="text-[11px] uppercase tracking-wide text-muted">Inicio</dt><dd className="font-semibold">{formatDateEs(c.start_date)}</dd></div>
            <div><dt className="text-[11px] uppercase tracking-wide text-muted">Fin</dt><dd className="font-semibold">{formatDateEs(c.end_date)}</dd></div>
            {/* No hay fecha de cierre propia: la última actualización de una campaña terminada o cancelada es su cierre. */}
            <div><dt className="text-[11px] uppercase tracking-wide text-muted">{c.status === "cancelled" ? "Cancelada" : "Cerrada"}</dt><dd className="font-semibold">{closed ? formatDateEs(c.updated_at) : "En curso"}</dd></div>
            <div><dt className="text-[11px] uppercase tracking-wide text-muted">Redes</dt><dd className="font-semibold">{c.platforms?.length ? c.platforms.map((p) => platformLabel(p)).join(", ") : "—"}</dd></div>
          </dl>
          {!closed && <p className="mt-3 rounded-lg bg-brand-soft px-3 py-2 text-xs text-brand-ink">La campaña sigue abierta: las cifras son provisionales y cambian cada día.</p>}
        </section>

        {/* KPIs */}
        <section className="rpt-section mt-8">
          <h2 className="font-display text-lg font-bold">Resultados</h2>
          <div className="mt-3 grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 sm:grid-cols-4">
            {tiles.map((t) => (
              <div key={t.label} className="rounded-xl border border-border px-4 py-3">
                <p className="text-[11px] uppercase tracking-wide text-muted">{t.label}</p>
                <p className="font-display text-xl font-extrabold sm:text-2xl">{t.value}</p>
                {t.hint && <p className="text-[11px] text-muted">{t.hint}</p>}
              </div>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-muted">
            {admin
              ? `Importes como los ve la organización (servicio del ${pct} %) y, debajo, en neto.`
              : ""}{" "}
            Presupuesto de la campaña: {c.budget_cents != null ? formatMoney(gross(c.budget_cents)) : "sin tope"}
            {admin && c.budget_cents != null ? ` (neto ${formatMoney(c.budget_cents)})` : ""}. Las views se miden cada día durante {measureDays} días desde cada publicación.
          </p>
        </section>

        {/* Spotify vs TikTok: la canción entera (Chartex) y las publicaciones de la campaña */}
        <section className="rpt-section mt-8">
          <h2 className="font-display text-lg font-bold">Spotify vs TikTok</h2>
          <div className="mt-3 rounded-xl border border-border p-4">
            <p className="text-sm font-semibold">{sound && "days" in sound && sound.songName ? `«${sound.songName}»` : "La canción"}: creaciones y views en TikTok y reproducciones en Spotify</p>
            {sound && "days" in sound ? (
              <div className="mt-3"><SoundChart days={sound.days} start={sound.start} songName={sound.songName} /></div>
            ) : (
              <p className="mt-2 text-xs text-muted">
                {(() => {
                  const why = sound?.missing ?? (c.sound_url ? "no_data" : "no_sound");
                  if (why === "error") return "No hemos podido leer las cifras de la canción ahora mismo. Vuelve a abrir el informe en un rato.";
                  if (why === "no_sound") return "La campaña no tiene sound de TikTok: sin él no podemos seguir la canción.";
                  if (why === "bad_link") return "El enlace del sound no es de un sonido de TikTok (tiktok.com/music/…): con el enlace del sonido aparece la gráfica.";
                  if (why === "not_configured") return admin ? "Falta configurar Chartex (CHARTEX_APP_ID y CHARTEX_APP_TOKEN en Vercel)." : "Las cifras de la canción aún no están disponibles.";
                  return "Todavía no tenemos las cifras de esta canción: aparecen cuando nuestro medidor la registra.";
                })()}
              </p>
            )}
            {spotifyUrl && <p className="mt-2 text-xs"><a href={spotifyUrl} target="_blank" rel="noreferrer" className="font-semibold text-brand-ink underline">Perfil de Spotify</a></p>}
          </div>
          <div className="mt-4 grid gap-4">
            <div className="rounded-xl border border-border p-4">
              <p className="flex items-center gap-1.5 text-sm font-semibold"><Icon name="tiktok" size={14} /> Vídeos de la campaña: publicaciones por día</p>
              {days.length ? (
                <table className="mt-2 w-full text-xs">
                  <thead className="text-left text-muted">
                    <tr><th scope="col" className="py-1">Día</th><th scope="col" className="text-right">Vídeos</th><th scope="col" className="w-[38%] px-2"><span className="sr-only">Gráfico</span></th><th scope="col" className="text-right">Views</th><th scope="col" className="text-right">Acumulado</th></tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {days.map((d) => (
                      <tr key={d.day}>
                        <td className="py-1">{formatDateEs(d.day)}</td>
                        <td className="text-right">{d.videos}</td>
                        <td className="px-2"><div aria-hidden="true" className="h-2 rounded-full bg-brand" style={{ width: `${Math.max(2, Math.round((d.views / maxDayViews) * 100))}%` }} /></td>
                        <td className="text-right">{formatNumber(d.views)}</td>
                        <td className="text-right font-semibold">{formatNumber(d.cumulativeViews)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="mt-2 text-xs text-muted">Todavía no hay vídeos publicados y comprobados.</p>
              )}
              {platforms.length > 1 && (
                <p className="mt-3 text-xs text-muted">Por red: {platforms.map((p) => `${platformLabel(p.platform)} ${p.videos} vídeo${p.videos === 1 ? "" : "s"} · ${formatNumber(p.views)} views`).join(" — ")}</p>
              )}
            </div>
          </div>
        </section>

        {/* Bolsa de premios */}
        {prizes && (
          <section className="rpt-section mt-8">
            <h2 className="font-display text-lg font-bold">Bolsa de premios{prizes !== "error" && !prizes.settledAt ? " (ranking provisional)" : ""}</h2>
            {prizes === "error" ? (
              <p className="mt-2 text-sm text-muted">No hemos podido cargar la bolsa de premios.</p>
            ) : prizeTop.length ? (
              <ol className="mt-3 grid gap-3 sm:grid-cols-3">
                {prizeTop.map((p) => (
                  <li key={p.rank} className="rounded-xl border border-border px-4 py-3">
                    <p className="font-display text-2xl font-extrabold text-brand-ink">{p.rank}.º</p>
                    <p className="font-semibold">{p.name}</p>
                    <p className="text-xs text-muted">{formatNumber(p.views)} views al cierre</p>
                    <p className="mt-1 text-sm font-semibold">{money(p.cents, false, true)}</p>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-2 text-sm text-muted">{prizeWaitText(prizes.wait, prizes.settleDays) ?? "Aún no hay vídeos en el ranking."}</p>
            )}
            {prizes !== "error" && prizes.poolCents != null && (
              <p className="mt-2 text-[11px] text-muted">
                Bolsa de premios: {formatMoney(gross(prizes.poolCents))} ({formatMoney(prizes.poolCents)} en premios para los creadores)
                {prizes.settledAt ? ` · repartida el ${formatDateEs(prizes.settledAt)}` : " · se reparte al cerrar la campaña"}.
              </p>
            )}
          </section>
        )}

        {/* Vídeos */}
        <section className="mt-8">
          <h2 className="font-display text-lg font-bold">Vídeos ({rows.length})</h2>
          {rows.length ? (
            <div className="mt-3 overflow-x-auto print:overflow-visible">
            <table className="w-full min-w-[640px] text-xs print:min-w-0">
              <thead className="border-b border-border text-left text-[10px] uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="py-2">Creador</th>
                  <th scope="col">Red</th>
                  <th scope="col">Enlace</th>
                  <th scope="col">Publicado</th>
                  <th scope="col" className="text-right">7 d</th>
                  <th scope="col" className="text-right">30 d</th>
                  <th scope="col" className="text-right">Actuales</th>
                  <th scope="col" className="text-right">Coste</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((v) => {
                  const url = v.published_url ?? v.video_url;
                  const paid = !!v.earning_id;
                  return (
                    <tr key={v.id}>
                      <td className="py-1.5 pr-2 font-semibold">{name(v.creator_id)}</td>
                      <td className="pr-2">{platformLabel(v.platform)}</td>
                      <td className="max-w-[220px] break-all pr-2">{url ? <a href={url} target="_blank" rel="noreferrer" className="text-brand-ink underline">{shortUrl(url)}</a> : "—"}</td>
                      <td className="whitespace-nowrap pr-2">{v.published_at ? formatDateEs(v.published_at) : <span className="text-muted">Sin publicar</span>}</td>
                      <td className="text-right">{formatNumber(v.views_7d)}</td>
                      <td className="text-right">{formatNumber(v.views_30d)}</td>
                      <td className="text-right font-semibold">{formatNumber(v.views)}</td>
                      <td className="whitespace-nowrap text-right">{paid || videoCost(v) ? money(videoCost(v)) : <span className="text-muted">Pendiente</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          ) : (
            <p className="mt-2 text-sm text-muted">Todavía no hay vídeos aprobados.</p>
          )}
        </section>

        <footer className="rpt-section mt-10 border-t border-border pt-3 text-[10px] text-muted">
          <p>
            Informe de {logo.name || "Ritmya"} · {c.name} · {orgName}. Views medidas por Ritmya en las publicaciones comprobadas; «7 d» y «30 d» son las views a 7 y 30 días de cada publicación. Coste: lo pagado por cada vídeo (con bonus si lo hubo)
            {admin ? "; importes como los ve la organización y en neto." : "."}
          </p>
        </footer>
      </article>
    </>
  );
}
