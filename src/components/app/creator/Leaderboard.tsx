import type { RankRow } from "@/lib/ranking";

const MEDAL = ["🥇", "🥈", "🥉"];

function Row({ r, i, meId, showDetail }: { r: RankRow; i: number; meId?: string; showDetail?: boolean }) {
  const me = r.creator_id === meId;
  return (
    <li className={`flex items-center gap-3 rounded-xl px-3 py-2.5 ${me ? "bg-brand/10 ring-1 ring-brand/40" : i < 3 ? "bg-white/[.03]" : ""}`}>
      <span className="w-7 text-center text-lg">{MEDAL[i] ?? <span className="text-xs font-bold text-white/40">{i + 1}</span>}</span>
      {r.avatar ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={r.avatar} alt="" className="h-8 w-8 rounded-full object-cover" />
      ) : (
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand/20 text-xs font-bold text-brand">{r.name[0]?.toUpperCase()}</span>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{r.name}{me ? <span className="ml-1 text-xs font-normal text-brand">(tú)</span> : null}</p>
        <p className="text-[11px] text-white/45">{r.videos} vídeo{r.videos !== 1 ? "s" : ""} · {r.on_time} a tiempo{r.strikes ? ` · ${r.strikes} aviso${r.strikes > 1 ? "s" : ""}` : ""}</p>
        {showDetail && (
          <p className="mt-0.5 text-[11px] text-white/40">{Object.entries(r.breakdown).map(([k, v]) => `${k} ${v > 0 ? "+" : ""}${v}`).join(" · ")}</p>
        )}
      </div>
      <span className="font-display text-lg font-extrabold text-brand">{r.points}<span className="ml-0.5 text-[10px] font-semibold text-white/40">pts</span></span>
    </li>
  );
}

export function CampaignLeaderboard({ rows, meId }: { rows: RankRow[]; meId?: string }) {
  if (!rows.length) return <p className="text-sm text-white/50">Todavía nadie ha sumado puntos en esta campaña. El primer vídeo aprobado abre el marcador.</p>;
  const top = rows.slice(0, 5);
  const mine = rows.findIndex((r) => r.creator_id === meId);
  return (
    <div>
      <ol className="space-y-1">{top.map((r, i) => <Row key={r.creator_id} r={r} i={i} meId={meId} />)}</ol>
      {mine >= 5 && (
        <ol className="mt-2 border-t border-white/10 pt-2"><Row r={rows[mine]} i={mine} meId={meId} /></ol>
      )}
    </div>
  );
}

export function QuarterLeaderboard({ rows, meId, showDetail }: { rows: RankRow[]; meId?: string; showDetail?: boolean }) {
  if (!rows.length) return <p className="text-sm text-white/50">Aún no hay puntos este trimestre.</p>;
  return <ol className="space-y-1">{rows.map((r, i) => <Row key={r.creator_id} r={r} i={i} meId={meId} showDetail={showDetail} />)}</ol>;
}
