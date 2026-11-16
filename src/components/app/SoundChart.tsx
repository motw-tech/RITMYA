"use client";
import { useState, type PointerEvent } from "react";
import type { SoundDay } from "@/lib/scraping/chartex-parse";

/**
 * Gráfica cruzada del audio de una campaña (reunión del 16/11/2026): vídeos nuevos y views en TikTok y streams en
 * Spotify, día a día. Las tres cifras van en escalas muy distintas (cientos de vídeos, cientos de miles de views), así
 * que cada línea se pinta en % de su mejor día, en un solo eje; al pasar por encima se ven las cifras reales.
 */
const SERIES = [
  { key: "creates", name: "Vídeos nuevos en TikTok", short: "Vídeos TikTok", color: "#2a78d6" },
  { key: "views", name: "Views en TikTok", short: "Views TikTok", color: "#eb6834" },
  { key: "streams", name: "Reproducciones en Spotify", short: "Spotify", color: "#1baf7a" },
] as const;
type Key = (typeof SERIES)[number]["key"];

const nf = new Intl.NumberFormat("es-ES", { useGrouping: "always" });
const big = (n: number) => (n >= 1e6 ? `${(n / 1e6).toLocaleString("es-ES", { maximumFractionDigits: 2 })} M` : nf.format(Math.round(n)));
const dayLabel = (iso: string) => {
  const [, m, d] = iso.split("-");
  return `${+d}/${+m}`;
};

const W = 900;
const H = 320;
const M = { t: 14, r: 16, b: 30, l: 44 };
const IW = W - M.l - M.r;
const IH = H - M.t - M.b;

export function SoundChart({ days, start, songName }: { days: SoundDay[]; start: string; songName: string | null }) {
  const [hover, setHover] = useState<number | null>(null);
  const n = days.length;
  const max = Object.fromEntries(SERIES.map((s) => [s.key, Math.max(1, ...days.map((d) => d[s.key] ?? 0))])) as Record<Key, number>;
  const x = (i: number) => M.l + (n > 1 ? (i / (n - 1)) * IW : IW / 2);
  const y = (pct: number) => M.t + IH - (pct / 100) * IH;
  const startIdx = days.findIndex((d) => d.date >= start);
  const before = days.filter((d) => d.date < start);
  const after = days.filter((d) => d.date >= start);
  /**
   * Cambio de la media diaria (16/11/2026): los días con dato desde el arranque frente al MISMO número de días con dato
   * justo antes. Comparar con todo el periodo anterior metía el lanzamiento de la canción (días casi a cero) y daba
   * subidas que no eran (Spotify +10 % en SECRETNOVIO cuando estaba plano o bajando).
   */
  const change = (k: Key): { pct: number; days: number } | null => {
    const a = after.map((r) => r[k]).filter((x): x is number => x != null);
    const b = before.map((r) => r[k]).filter((x): x is number => x != null).slice(-a.length);
    if (!a.length || b.length < a.length) return null;
    const mean = (v: number[]) => v.reduce((x, y) => x + y, 0) / v.length;
    const mb = mean(b);
    return mb > 0 ? { pct: mean(a) / mb - 1, days: a.length } : null;
  };
  const sumAfter = (k: Key) => after.reduce((a, r) => a + (r[k] ?? 0), 0);
  const step = Math.max(1, Math.ceil(n / 10));

  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    setHover(Math.max(0, Math.min(n - 1, Math.round(((px - M.l) / IW) * (n - 1)))));
  };
  const row = hover != null ? days[hover] : null;
  const label = `${SERIES.map((s) => s.name).join(", ")}${songName ? ` de ${songName}` : ""}, en % del mejor día de cada una`;

  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-3">
        {SERIES.map((s) => {
          const ch = change(s.key);
          return (
            <div key={s.key} className="rounded-xl border border-border p-3">
              <p className="flex items-center gap-1.5 text-xs text-muted"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} aria-hidden="true" />{s.name}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums">{big(sumAfter(s.key))}</p>
              <p className="text-[11px] text-muted">desde que arrancó la campaña{ch != null ? ` · media diaria ${ch.pct >= 0 ? "+" : ""}${Math.round(ch.pct * 100)} % frente a los ${ch.days} días anteriores` : ""}</p>
            </div>
          );
        })}
      </div>

      <div className="relative mt-4">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="block h-auto w-full text-muted">
          {[0, 25, 50, 75, 100].map((p) => (
            <g key={p}>
              <line x1={M.l} x2={W - M.r} y1={y(p)} y2={y(p)} stroke="currentColor" strokeOpacity={0.18} />
              <text x={M.l - 8} y={y(p) + 4} textAnchor="end" fontSize={12} fill="currentColor">{p} %</text>
            </g>
          ))}
          {days.map((d, i) => (i % step === 0 || i === n - 1 ? <text key={d.date} x={x(i)} y={H - 8} textAnchor="middle" fontSize={12} fill="currentColor">{dayLabel(d.date)}</text> : null))}
          {startIdx >= 0 && (
            <g>
              <line x1={x(startIdx)} x2={x(startIdx)} y1={M.t} y2={M.t + IH} stroke="currentColor" strokeDasharray="4 4" />
              <text x={x(startIdx) + 6} y={M.t + 12} fontSize={12} className="fill-foreground">Campaña en Ritmya</text>
            </g>
          )}
          {SERIES.map((s) => {
            const pts = days.map((d, i) => (d[s.key] == null ? null : `${x(i)},${y(((d[s.key] as number) / max[s.key]) * 100)}`)).filter(Boolean);
            return <polyline key={s.key} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" points={pts.join(" ")} />;
          })}
          {row && (
            <g>
              <line x1={x(hover!)} x2={x(hover!)} y1={M.t} y2={M.t + IH} className="stroke-foreground" strokeWidth={1} />
              {SERIES.map((s) => (row[s.key] == null ? null : <circle key={s.key} cx={x(hover!)} cy={y(((row[s.key] as number) / max[s.key]) * 100)} r={4} fill={s.color} className="stroke-surface" strokeWidth={2} />))}
            </g>
          )}
          <rect x={M.l} y={M.t} width={IW} height={IH} fill="transparent" onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)} />
        </svg>
        {row && (
          <div className="pointer-events-none absolute top-2 min-w-44 rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-sm print:hidden" style={hover! > n / 2 ? { right: `${100 - (x(hover!) / W) * 100 + 2}%` } : { left: `${(x(hover!) / W) * 100 + 2}%` }}>
            <p className="mb-1 font-semibold">{dayLabel(row.date)}{row.date === days[startIdx]?.date ? " · campaña" : ""}</p>
            {SERIES.map((s) => (
              <p key={s.key} className="flex justify-between gap-4">
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: s.color }} aria-hidden="true" />{s.short}</span>
                <span className="tabular-nums">{row[s.key] == null ? "sin dato" : nf.format(row[s.key] as number)}</span>
              </p>
            ))}
          </div>
        )}
      </div>

      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {SERIES.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5"><span className="h-[3px] w-4 rounded" style={{ background: s.color }} aria-hidden="true" />{s.name} <span className="text-muted">(mejor día {big(max[s.key])})</span></span>
        ))}
      </p>
      <p className="mt-2 text-xs text-muted">
        Cada línea en % de su mejor día. Las cifras de TikTok son de todos los vídeos con la canción (no solo los de la campaña); las views de cada día son las que se ganaron ese día. Spotify suele ir un día por detrás. Las veces guardado en Spotify solo se ven en Spotify for Artists.
      </p>

      <details className="mt-3 text-xs">
        <summary className="cursor-pointer font-semibold">Ver los datos día a día</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[28rem]">
            <thead className="text-left text-muted">
              <tr><th scope="col" className="py-1">Día</th>{SERIES.map((s) => <th key={s.key} scope="col" className="text-right">{s.name}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-border">
              {days.map((d) => (
                <tr key={d.date} className={d.date >= start ? "bg-foreground/[0.03]" : ""}>
                  <td className="py-1">{dayLabel(d.date)}{d.date === days[startIdx]?.date ? " · campaña" : ""}</td>
                  {SERIES.map((s) => <td key={s.key} className="text-right tabular-nums">{d[s.key] == null ? "—" : nf.format(d[s.key] as number)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
