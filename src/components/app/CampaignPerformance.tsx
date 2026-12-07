import { formatMoney, formatNumber } from "@/lib/pricing";
import { cpmCents, videoCost as netCost } from "@/lib/campaign-metrics";
import { toOrgPrice } from "@/lib/economics";
import type { CampaignVideo } from "@/lib/database.types";

/**
 * Resultados de una campaña (#146): views totales de los vídeos publicados, CPM real (lo pagado por los vídeos con
 * views medidas / sus views × 1.000), por creador y mejores vídeos. Para el artista (oscuro) y el admin (claro).
 * `measureDays`: días que se siguen las views desde la publicación (bonus_day de los parámetros; 30 por defecto).
 * `servicePct` (artista): lo pagado y el CPM como precios, con su % de servicio dentro (toOrgPrice; docs/precios-y-comisiones.md).
 * `showCpm={false}` (artista): sin CPM ni lo pagado; el artista no ve el CPM en su panel (reglas del 14/11/2026).
 */
export function CampaignPerformance({ videos, names, light = false, measureDays = 30, servicePct, showCpm = true }: { videos: CampaignVideo[]; names: Record<string, string>; light?: boolean; measureDays?: number; servicePct?: number; showCpm?: boolean }) {
  const videoCost = (v: CampaignVideo) => toOrgPrice(netCost(v), servicePct);
  const approved = videos.filter((v) => v.status === "approved");
  const measured = approved.filter((v) => v.views != null && v.publication_status !== "pending");
  const views = measured.reduce((a, v) => a + (v.views ?? 0), 0);
  const cost = measured.reduce((a, v) => a + videoCost(v), 0);
  const cpm = cpmCents(cost, views);
  const published = approved.filter((v) => v.publication_status === "verified" || v.publication_status === "removed").length;
  const byCreator = new Map<string, { videos: number; views: number; cost: number }>();
  for (const v of measured) {
    const r = byCreator.get(v.creator_id) ?? { videos: 0, views: 0, cost: 0 };
    r.videos++;
    r.views += v.views ?? 0;
    r.cost += videoCost(v);
    byCreator.set(v.creator_id, r);
  }
  const top = [...measured].sort((a, b) => (b.views ?? 0) - (a.views ?? 0)).slice(0, 3);
  const muted = light ? "text-muted" : "text-muted";
  const line = light ? "divide-border" : "divide-border";
  const tile = light ? "rounded-lg border border-border px-3 py-2" : "rounded-xl bg-foreground/[0.03] px-3 py-2";

  return (
    <div className="text-sm">
      <div className={`grid grid-cols-1 gap-2 ${showCpm ? "min-[400px]:grid-cols-3" : "min-[400px]:grid-cols-2"}`}>
        <div className={tile}><p className={`text-xs font-medium ${muted}`}>Views</p><p className="text-xl font-semibold">{formatNumber(views)}</p></div>
        {showCpm && <div className={tile}><p className={`text-xs font-medium ${muted}`}>CPM real</p><p className="text-xl font-semibold">{cpm != null ? formatMoney(cpm) : "—"}</p></div>}
        <div className={tile}><p className={`text-xs font-medium ${muted}`}>Publicados</p><p className="text-xl font-semibold">{published}/{approved.length}</p></div>
      </div>
      <p className={`mt-2 text-xs ${muted}`}>
        {measured.length && showCpm
          ? `CPM = lo pagado por los ${measured.length} vídeo${measured.length !== 1 ? "s" : ""} con views medidas (${formatMoney(cost)}) / sus views × 1.000. Las views se actualizan cada día durante ${measureDays} días desde la publicación.`
          : measured.length
          ? `Las views se actualizan cada día durante ${measureDays} días desde la publicación.`
          : `Las views aparecen cuando los creadores publican sus vídeos aprobados y los medimos (cada día durante ${measureDays} días).`}
      </p>
      {byCreator.size > 0 && (
        <div className="mt-3 overflow-x-auto"><table className="w-full text-xs [&_td+td]:pl-3 [&_th+th]:pl-3">
          <thead className={`text-left ${muted}`}><tr><th className="py-1">Creador</th><th className="text-right">Vídeos</th><th className="text-right">Views</th>{showCpm && <th className="text-right">CPM</th>}</tr></thead>
          <tbody className={`divide-y ${line}`}>
            {[...byCreator.entries()].sort((a, b) => b[1].views - a[1].views).map(([id, r]) => {
              const c = cpmCents(r.cost, r.views);
              return (
                <tr key={id}>
                  <td className="py-1.5 font-medium">{names[id] ?? "Creador"}</td>
                  <td className="text-right">{r.videos}</td>
                  <td className="text-right">{formatNumber(r.views)}</td>
                  {showCpm && <td className="text-right">{c != null ? formatMoney(c) : "—"}</td>}
                </tr>
              );
            })}
          </tbody>
        </table></div>
      )}
      {top.length > 0 && (
        <div className="mt-3">
          <p className={`text-xs font-medium ${muted}`}>Mejores vídeos</p>
          <ol className="mt-1 space-y-1 text-xs">
            {top.map((v, i) => (
              <li key={v.id} className="flex items-center gap-2">
                <span className={muted}>{i + 1}.</span>
                <span className="min-w-0 flex-1 truncate">{names[v.creator_id] ?? "Creador"}</span>
                {v.published_url ? <a href={v.published_url} target="_blank" rel="noreferrer" className="text-brand hover:underline">{formatNumber(v.views)} views</a> : <span>{formatNumber(v.views)} views</span>}
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
