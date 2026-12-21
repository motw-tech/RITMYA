import type { CampaignPrizeInfo } from "@/lib/prize-data";
import { placeLabel, prizeCloseText, prizeRuleText, prizeUnmeasured, prizeWaitText, ratioText } from "@/lib/prizes";
import { formatMoney, formatNumber } from "@/lib/pricing";
import { formatPct } from "@/lib/format";
import { formatDateEs } from "@/lib/dates";
import { toOrgGross, toOrgGrossParts } from "@/lib/economics";

/**
 * Bolsa de premios de una campaña (top 3 por views a los N días del cierre —prize_settle_days— frente a la media de cada
 * creador; el mismo criterio en el tablero, el informe y el reparto: A6c de la auditoría de Joan): importes, estado del
 * reparto y ranking (provisional mientras no se reparte; los premiados, después). La usan la ficha del creador (con
 * `meId`: su posición), la de la organización y la del admin (`light`, con los vídeos sin medir marcados).
 * Los premios son euros del total de la campaña (5 % de 1.000 € = 50 € para los creadores: 25, 15 y 10 €). El creador y
 * el admin los ven en neto; el artista (`audience="org"`), como todo su dinero, en neto ÷ (1 − % de la campaña) con
 * `servicePct` (M4: 50 € → 62,50 € con un 20 %, la misma cifra que la barra, el informe y Saldo y facturas), con lo que
 * reciben los creadores debajo.
 */
export function PrizeBoard({ info, light = false, meId, limit = 10, audience, servicePct }: { info: CampaignPrizeInfo; light?: boolean; meId?: string; limit?: number; audience: "creator" | "org" | "admin"; /** % de servicio de la campaña: obligatorio para el artista. */ servicePct?: number | null }) {
  // Importes como los ve cada uno (para el artista, en bruto).
  const m = (cents: number): number => (audience === "org" ? toOrgGross(cents, servicePct) : cents);
  const grossShown = audience === "org" && info.poolCents != null && m(info.poolCents) !== info.poolCents;
  const muted = "text-muted";
  const strong = "font-semibold";
  const row = "border-border";
  const settled = !!info.settledAt;
  // El artista ve cada puesto en bruto, repartido para que los puestos sumen la bolsa al céntimo (DIN-03).
  const grossPlaces = audience === "org" && info.amounts.length && info.amounts.every((x) => x != null) ? toOrgGrossParts(info.amounts as number[], servicePct) : null;
  const places = info.split.map((pct, i) => ({ rank: i + 1, pct, cents: info.amounts[i] ?? null, shown: grossPlaces?.[i] ?? null }));
  const mine = meId ? info.standings.find((s) => s.creator_id === meId) : undefined;
  const myPrize = meId ? info.winners.find((w) => w.creator_id === meId) : undefined;
  const shown = info.standings.slice(0, limit);
  // Criterio único (A6c): las views a los N días del cierre, cuando se reparte.
  const closeText = prizeCloseText(info.settleDays);
  const unmeasured = audience === "admin" ? info.standings.filter((s) => prizeUnmeasured(s, info.finishedAt)) : [];

  return (
    <div className="space-y-3 text-sm">
      {/* Artista y creador ven los premios en euros: el total y lo de cada puesto. */}
      <p className={muted}>
        {audience === "org"
          ? `${info.poolCents != null ? `${formatMoney(m(info.poolCents))} de la campaña` : "Parte de la campaña"} se reparte${info.poolCents != null ? "n" : ""} entre los ${info.split.length || 3} vídeos con mejor rendimiento, para que los creadores den lo mejor.${grossShown && info.poolCents != null ? ` ${formatMoney(info.poolCents)} para los creadores.` : ""}`
          : audience === "creator"
            ? `${info.poolCents != null ? `Se reparten ${formatMoney(info.poolCents)}` : "Hay premio"} entre los ${info.split.length || 3} mejores vídeos de la campaña, según sus views ${closeText} frente a la mediana de views de cada creador.`
            : `${formatPct(info.poolPct)} del presupuesto para el top ${info.split.length || 3}: el mejor vídeo de cada creador, por sus views ${closeText} frente a su mediana de views.`}
        {prizeRuleText(info.minRatio) ? ` ${prizeRuleText(info.minRatio)}` : ""}
      </p>
      {places.length > 0 ? (
        <ul className="grid gap-2 sm:grid-cols-3">
          {places.map((p) => (
            <li key={p.rank} className={`rounded-xl border px-3 py-2 ${row}`}>
              <p className={`text-xs font-medium ${muted}`}>{placeLabel(p.rank)} puesto</p>
              <p className={`text-xl font-semibold ${light ? "" : "text-brand"}`}>{p.cents != null ? formatMoney(p.shown ?? m(p.cents)) : audience === "admin" ? formatPct(p.pct) : "—"}</p>
              {p.cents != null && audience === "admin" && <p className={`text-[11px] ${muted}`}>{formatPct(p.pct)} del presupuesto</p>}
            </li>
          ))}
        </ul>
      ) : (
        <p className={muted}>Esta campaña no reparte premios.</p>
      )}

      {settled ? (
        <div className={`rounded-lg px-3 py-2 ${light ? "bg-brand-soft/60" : "bg-foreground/[0.03]"}`}>
          <p className={strong}>Premios repartidos el {formatDateEs(info.settledAt)}</p>
          <p className={`mt-0.5 text-xs ${muted}`}>
            {info.note}
            {audience !== "creator" && info.awardedCents != null ? ` Pagado: ${formatMoney(m(info.awardedCents))}.` : ""}
            {audience !== "creator" && info.releasedCents ? ` Liberado a la organización: ${formatMoney(m(info.releasedCents))}.` : ""}
          </p>
          {myPrize && <p className="mt-1 text-sm font-semibold text-ok">Has quedado {placeLabel(myPrize.rank)}: {formatMoney(myPrize.amount_cents)} en Mi cartera.</p>}
        </div>
      ) : (
        <p className={`text-xs ${muted}`}>
          {prizeWaitText(info.wait, info.settleDays) ?? "Campaña cerrada: los premios se reparten en la próxima pasada diaria."}
          {info.noBalanceSince && audience !== "creator" ? ` Pendiente de saldo de la organización desde el ${formatDateEs(info.noBalanceSince)}.` : ""}
        </p>
      )}

      {meId && !settled && (
        <p className={strong}>
          {mine ? `Tu posición provisional: ${placeLabel(mine.rank)} (${ratioText(mine.ratio)} tu mediana${mine.measured ? ", con las views medidas tras el cierre" : ", con las views de ahora"})${mine.prize_cents ? ` · ${formatMoney(mine.prize_cents)} si se mantiene` : ""}.` : `Aún no puntúas: cuenta tu mejor vídeo publicado y verificado en esta campaña${info.minRatio > 0 ? `, si llega a ${ratioText(info.minRatio)} tu mediana` : ""}.`}
        </p>
      )}

      {settled ? (
        info.winners.length > 0 && (
          <ol className={`divide-y ${light ? "divide-border" : "divide-border"}`}>
            {info.winners.map((w) => (
              <li key={w.rank} className="flex items-center justify-between gap-3 py-2">
                <span className={w.creator_id === meId ? "font-semibold text-brand" : ""}>{placeLabel(w.rank)} {w.name}</span>
                <span className={`text-xs ${muted}`}>{formatNumber(w.views_7d)} views {closeText} · media {formatNumber(w.median_views)} · {ratioText(w.ratio)} su media</span>
                <strong>{formatMoney(m(w.amount_cents))}</strong>
              </li>
            ))}
          </ol>
        )
      ) : shown.length > 0 ? (
        <div>
          <p className={`mb-1 text-xs font-medium ${muted}`}>Ranking provisional</p>
          <ol className={`divide-y ${light ? "divide-border" : "divide-border"}`}>
            {shown.map((s) => (
              <li key={s.creator_id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-2">
                <span className={s.creator_id === meId ? "font-semibold text-brand" : ""}>{placeLabel(s.rank)} {s.name}{s.creator_id === meId ? " (tú)" : ""}</span>
                <span className={`text-xs ${muted}`}>
                  {formatNumber(s.views)} views{s.measured ? " tras el cierre" : " ahora"} · media {formatNumber(s.median_views)} · {ratioText(s.ratio)} su media
                  {audience === "admin" && prizeUnmeasured(s, info.finishedAt) ? <span className="ml-1 font-semibold text-danger">· sin medir</span> : null}
                </span>
                {s.prize_cents > 0 ? <strong>{formatMoney(m(s.prize_cents))}</strong> : <span className={`text-xs ${muted}`}>—</span>}
              </li>
            ))}
          </ol>
          {mine && mine.rank > limit && <p className={`mt-1 text-xs ${muted}`}>Tú vas {placeLabel(mine.rank)}.</p>}
        </div>
      ) : (
        <p className={`text-xs ${muted}`}>Todavía no hay vídeos publicados y verificados que puntúen.</p>
      )}

      {unmeasured.length > 0 && (
        <p className="rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger">
          {unmeasured.length} vídeo{unmeasured.length > 1 ? "s" : ""} sin medir después del cierre: si no, puntúa{unmeasured.length > 1 ? "n" : ""} con su última medida. Anota las views a mano en la publicación de cada vídeo antes del reparto.
        </p>
      )}
    </div>
  );
}
