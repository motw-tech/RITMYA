import type { CampaignPrizeInfo } from "@/lib/prize-data";
import { PRIZE_WAIT_TEXT, placeLabel, prizeUnmeasured, ratioText } from "@/lib/prizes";
import { formatMoney as formatNet, formatNumber } from "@/lib/pricing";
import { toOrgGross } from "@/lib/economics";
import { formatPct } from "@/lib/format";
import { formatDateEs } from "@/lib/dates";

/**
 * Bolsa de premios de una campaña (top 3 por views al cerrar la campaña frente a la media de cada creador): importes, estado del
 * reparto y ranking (provisional mientras no se reparte; los premiados, después). La usan la ficha del creador (con
 * `meId`: su posición), la de la organización y la del admin (`light`, con los vídeos sin medir marcados).
 * `servicePct` (organización): sus importes en bruto, con su % de servicio dentro (reunión del 06/11/2026).
 */
export function PrizeBoard({ info, light = false, meId, limit = 10, audience, servicePct }: { info: CampaignPrizeInfo; light?: boolean; meId?: string; limit?: number; audience: "creator" | "org" | "admin"; servicePct?: number }) {
  const formatMoney = (cents: number | null | undefined) => formatNet(audience === "org" ? toOrgGross(cents, servicePct) : cents);
  const muted = light ? "text-muted" : "text-white/60";
  const strong = light ? "font-semibold" : "font-semibold text-white";
  const row = light ? "border-border" : "border-white/10";
  const settled = !!info.settledAt;
  const places = info.split.map((pct, i) => ({ rank: i + 1, pct, cents: info.amounts[i] ?? null }));
  const mine = meId ? info.standings.find((s) => s.creator_id === meId) : undefined;
  const myPrize = meId ? info.winners.find((w) => w.creator_id === meId) : undefined;
  const shown = info.standings.slice(0, limit);
  const unmeasured = audience === "admin" ? info.standings.filter((s) => prizeUnmeasured(s, info.finishedAt)) : [];

  return (
    <div className="space-y-3 text-sm">
      {/* Reunión del 09/11/2026: el creador ve euros (no %); el artista, solo el texto informativo. */}
      <p className={muted}>
        {audience === "org"
          ? `Para el óptimo rendimiento de los creadores, destinamos un ${formatPct(Math.round(info.poolPct * (100 - (servicePct ?? 0))) / 100)} de la campaña a los vídeos con mejor rendimiento.`
          : audience === "creator"
            ? `${info.poolCents != null ? `Se reparten ${formatMoney(info.poolCents)}` : "Hay premio"} entre los ${info.split.length || 3} mejores vídeos de la campaña, según sus views al terminarla frente a la media de views de cada creador.`
            : `${formatPct(info.poolPct)} de la bolsa para el top ${info.split.length || 3}: el mejor vídeo de cada creador, por sus views al finalizar la campaña frente a su media de views.`}
      </p>
      {audience === "org" ? null : places.length > 0 ? (
        <ul className="grid gap-2 sm:grid-cols-3">
          {places.map((p) => (
            <li key={p.rank} className={`rounded-xl border px-3 py-2 ${row}`}>
              <p className={`text-[11px] uppercase tracking-wide ${muted}`}>{placeLabel(p.rank)} puesto</p>
              <p className={`font-display text-xl font-extrabold ${light ? "" : "text-brand"}`}>{p.cents != null ? formatMoney(p.cents) : audience === "admin" ? formatPct(p.pct) : "—"}</p>
              {p.cents != null && audience === "admin" && <p className={`text-[11px] ${muted}`}>{formatPct(p.pct)} de la bolsa</p>}
            </li>
          ))}
        </ul>
      ) : (
        <p className={muted}>Esta campaña no reparte premios.</p>
      )}

      {settled ? (
        <div className={`rounded-lg px-3 py-2 ${light ? "bg-brand-soft/60" : "bg-white/[.04]"}`}>
          <p className={strong}>Premios repartidos el {formatDateEs(info.settledAt)}</p>
          <p className={`mt-0.5 text-xs ${muted}`}>
            {info.note}
            {audience !== "creator" && info.awardedCents != null ? ` Pagado: ${formatMoney(info.awardedCents)}.` : ""}
            {audience !== "creator" && info.releasedCents ? ` Liberado a la organización: ${formatMoney(info.releasedCents)}.` : ""}
          </p>
          {myPrize && <p className="mt-1 text-sm font-semibold text-ok">Has quedado {placeLabel(myPrize.rank)}: {formatMoney(myPrize.amount_cents)} en Mi dinero.</p>}
        </div>
      ) : (
        <p className={`text-xs ${muted}`}>
          {(info.wait && PRIZE_WAIT_TEXT[info.wait]) ?? "Campaña cerrada: los premios se reparten en la próxima pasada diaria."}
          {info.noBalanceSince && audience !== "creator" ? ` Pendiente de saldo de la organización desde el ${formatDateEs(info.noBalanceSince)}.` : ""}
        </p>
      )}

      {meId && !settled && (
        <p className={strong}>
          {mine ? `Tu posición provisional: ${placeLabel(mine.rank)} (${ratioText(mine.ratio)} tu media${mine.measured ? ", ya con las views del cierre" : ", con las views de ahora"})${mine.prize_cents ? ` · ${formatMoney(mine.prize_cents)} si se mantiene` : ""}.` : "Aún no puntúas: cuenta tu mejor vídeo publicado y verificado en esta campaña."}
        </p>
      )}

      {settled ? (
        info.winners.length > 0 && (
          <ol className={`divide-y ${light ? "divide-border" : "divide-white/10"}`}>
            {info.winners.map((w) => (
              <li key={w.rank} className="flex items-center justify-between gap-3 py-2">
                <span className={w.creator_id === meId ? "font-semibold text-brand" : ""}>{placeLabel(w.rank)} {w.name}</span>
                <span className={`text-xs ${muted}`}>{formatNumber(w.views_7d)} views al cerrar · {ratioText(w.ratio)} su media</span>
                <strong>{formatMoney(w.amount_cents)}</strong>
              </li>
            ))}
          </ol>
        )
      ) : shown.length > 0 ? (
        <div>
          <p className={`mb-1 text-[11px] uppercase tracking-wide ${muted}`}>Ranking provisional</p>
          <ol className={`divide-y ${light ? "divide-border" : "divide-white/10"}`}>
            {shown.map((s) => (
              <li key={s.creator_id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-2">
                <span className={s.creator_id === meId ? "font-semibold text-brand" : ""}>{placeLabel(s.rank)} {s.name}{s.creator_id === meId ? " (tú)" : ""}</span>
                <span className={`text-xs ${muted}`}>
                  {formatNumber(s.views)} views{s.measured ? " al cerrar" : " ahora"} · {ratioText(s.ratio)} su media
                  {audience === "admin" && prizeUnmeasured(s, info.finishedAt) ? <span className="ml-1 font-semibold text-danger">· sin medir</span> : null}
                </span>
                {s.prize_cents > 0 ? <strong>{formatMoney(s.prize_cents)}</strong> : <span className={`text-xs ${muted}`}>—</span>}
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
