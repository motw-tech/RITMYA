import type { RankRow } from "@/lib/ranking";

const MEDAL = ["🥇", "🥈", "🥉"];

/**
 * Fila del ranking. Los avisos y el desglose de puntos solo se ven en la fila propia (#102): del resto, puesto,
 * nombre y puntos.
 */
function Row({ r, i, meId }: { r: RankRow; i: number; meId?: string }) {
  const me = r.creator_id === meId;
  return (
    <li className={`flex items-center gap-3 rounded-xl px-3 py-2.5 ${me ? "bg-brand/10 ring-1 ring-brand/40" : i < 3 ? "bg-foreground/[0.03]" : ""}`} aria-current={me ? "true" : undefined}>
      <span className="w-7 text-center text-lg">{MEDAL[i] ? <span role="img" aria-label={`Puesto ${i + 1}`}>{MEDAL[i]}</span> : <span className="text-xs font-bold text-subtle">{i + 1}</span>}</span>
      {r.avatar ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={r.avatar} alt="" loading="lazy" decoding="async" className="h-8 w-8 rounded-full object-cover" referrerPolicy="no-referrer" />
      ) : (
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand/20 text-xs font-bold text-brand" aria-hidden>{r.name[0]?.toUpperCase()}</span>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{r.name}{me ? <span className="ml-1 text-xs font-normal text-brand">(tú)</span> : null}</p>
        <p className="text-[11px] text-dim">{r.videos} vídeo{r.videos !== 1 ? "s" : ""} aprobado{r.videos !== 1 ? "s" : ""}{me ? ` · ${r.on_time} a tiempo${r.strikes ? ` · ${r.strikes} aviso${r.strikes > 1 ? "s" : ""}` : ""}` : ""}</p>
        {me && Object.keys(r.breakdown).length > 0 && <p className="mt-0.5 text-[11px] text-dim">{Object.entries(r.breakdown).map(([k, v]) => `${k} ${v > 0 ? "+" : ""}${v}`).join(" · ")}</p>}
      </div>
      <span className=" text-lg font-semibold text-brand">{r.points}<span className="ml-0.5 text-[10px] font-semibold text-dim">pts</span></span>
    </li>
  );
}

/** Los N primeros y, si no está entre ellos, la fila propia (#130). */
function TopAndMe({ rows, meId, top }: { rows: RankRow[]; meId?: string; top: number }) {
  const mine = rows.findIndex((r) => r.creator_id === meId);
  return (
    <div>
      <ol className="space-y-1">{rows.slice(0, top).map((r, i) => <Row key={r.creator_id} r={r} i={i} meId={meId} />)}</ol>
      {mine >= top && (
        <ol className="mt-2 border-t border-border pt-2" start={mine + 1}><Row r={rows[mine]} i={mine} meId={meId} /></ol>
      )}
    </div>
  );
}

export function CampaignLeaderboard({ rows, meId }: { rows: RankRow[]; meId?: string }) {
  if (!rows.length) return <p className="text-sm text-subtle">Todavía nadie ha sumado puntos en esta campaña. El primer vídeo que se apruebe abre el marcador.</p>;
  return <TopAndMe rows={rows} meId={meId} top={5} />;
}

export function QuarterLeaderboard({ rows, meId }: { rows: RankRow[]; meId?: string }) {
  if (!rows.length) return <p className="text-sm text-subtle">Aún no hay puntos este trimestre.</p>;
  return <TopAndMe rows={rows} meId={meId} top={50} />;
}
