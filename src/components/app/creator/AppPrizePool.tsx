import Link from "next/link";
import { Icon } from "@/components/app/icons";
import { formatMoney, formatNumber } from "@/lib/pricing";
import { placeLabel, prizeRuleText } from "@/lib/prizes";
import type { CampaignPrizeInfo } from "@/lib/prize-data";

/** «Vas 2.º en la bolsa de premios · 15 € extra» o «Tu posición: aún no puntúas». */
export function myPrizeText(info: CampaignPrizeInfo, meId: string): string {
  const won = info.winners.find((w) => w.creator_id === meId);
  if (won) return `Quedaste ${placeLabel(won.rank)} en la bolsa de premios · ${formatMoney(won.amount_cents)} extra`;
  const mine = info.standings.find((s) => s.creator_id === meId);
  if (mine && mine.rank <= info.amounts.length) return `Vas ${placeLabel(mine.rank)} en la bolsa de premios · ${formatMoney(info.amounts[mine.rank - 1] ?? 0)} extra`;
  if (mine) return `Vas ${placeLabel(mine.rank)} en la bolsa de premios`;
  return "Tu posición: aún no puntúas";
}

/**
 * Bolsa de premios en la ficha de campaña de la app (especificación, Detalle de campaña): tarjeta azul con el trofeo,
 * botón «i» que despliega la explicación, premios 1.º/2.º/3.º, ranking provisional con nombres ocultos (llega ya
 * anonimizado), la posición propia y la frase de que cuenta frente a la media de cada creador.
 */
export function AppPrizePool({ info, meId }: { info: CampaignPrizeInfo; meId: string }) {
  const rows = info.winners.length ? info.winners.map((w) => ({ rank: w.rank, id: w.creator_id, name: w.name, ratio: w.ratio, views: w.views_7d })) : info.standings.slice(0, 5).map((s) => ({ rank: s.rank, id: s.creator_id, name: s.name, ratio: s.ratio, views: s.views }));
  return (
    <section id="bolsa" className="vz-app-dark scroll-mt-20 px-5 py-5" aria-labelledby="bolsa-titulo">
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
          <Icon name="trophy" size={22} />
          <h2 id="bolsa-titulo" className="flex-1 text-lg font-extrabold">Bolsa de premios</h2>
          <span className="flex h-11 w-11 items-center justify-center rounded-full border border-cream/30 text-sm font-bold" aria-label="Cómo funciona">i</span>
        </summary>
        <div className="vz-app-dark-box mt-3 space-y-2 px-4 py-3 text-sm">
          <p>{info.settleDays === 1 ? "Un día" : `${info.settleDays} días`} después de cerrar la campaña, los 3 vídeos que mejor funcionan se reparten la bolsa de premios.</p>
          <p>Cuenta las views de tu vídeo frente a tu propia media, no las views totales: alguien con menos seguidores puede ganar.{prizeRuleText(info.minRatio) ? ` ${prizeRuleText(info.minRatio)}` : ""}</p>
          <p>El vídeo tiene que seguir publicado al menos 30 días para optar al premio. Si no ganas, cobras lo pactado igual.</p>
        </div>
      </details>
      {info.amounts.length > 0 && (
        <ul className="mt-4 grid grid-cols-3 gap-2 text-center">
          {info.amounts.map((a, i) => (
            <li key={i} className="vz-app-dark-box px-2 py-3">
              <p className="text-xs font-semibold opacity-80">{placeLabel(i + 1)}</p>
              <p className="text-xl font-extrabold tabular-nums">{formatMoney(a)}</p>
            </li>
          ))}
        </ul>
      )}
      {rows.length > 0 && (
        <div className="mt-4">
          <p className="text-sm font-semibold opacity-80">{info.winners.length ? "Ganadores" : "Ranking provisional"}</p>
          <ol className="mt-2 space-y-1.5 text-sm">
            {rows.map((r) => (
              <li key={`${r.rank}-${r.id}`} className={`flex items-center gap-3 rounded-xl px-3 py-2 ${r.id === meId ? "bg-cream text-foreground" : "bg-navy-2"}`}>
                <span className="w-7 font-bold tabular-nums">{placeLabel(r.rank)}</span>
                <span className="min-w-0 flex-1 truncate font-semibold">{r.id === meId ? "Tú" : r.name}</span>
                <span className="tabular-nums opacity-80">{r.ratio ? `×${String(Math.round(r.ratio * 10) / 10).replace(".", ",")}` : `${formatNumber(r.views)} views`}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      <p className="mt-4 text-[15px] font-bold">{myPrizeText(info, meId)}</p>
      <p className="mt-1 text-sm opacity-80">Cuenta frente a la mediana de views de cada creador, no las views totales.</p>
      <Link href="/app/creador/premios" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">¿Cómo funciona el ranking?</Link>
    </section>
  );
}
