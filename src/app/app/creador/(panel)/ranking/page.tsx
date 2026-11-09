import { Banner, Notice, Panel, SectionTitle, Tile } from "@/components/app/creator/ui";
import { QuarterLeaderboard } from "@/components/app/creator/Leaderboard";
import { requireRole } from "@/lib/auth";
import { getPanelContent } from "@/lib/config";
import { RULES, quarterLabel, quarterRanking, rankingOrNull } from "@/lib/ranking";
import { quarterEndLabel } from "@/lib/ranking-rules";

export const metadata = { title: "Ranking" };

export default async function CreatorRanking() {
  const s = await requireRole("creator");
  const [ranking, panel] = await Promise.all([rankingOrNull(quarterRanking()), getPanelContent()]);
  const failed = ranking === null;
  const rows = ranking ?? [];
  const me = rows.find((r) => r.creator_id === s.userId);
  const pos = rows.findIndex((r) => r.creator_id === s.userId);
  // Cada premio conserva su puesto (1º, 2º, 3º): un hueco no corre los siguientes hacia arriba.
  const prizes = panel.ranking_prizes.slice(0, 3).map((p, i) => ({ p: (p ?? "").trim(), i })).filter((x) => x.p);
  return (
    <>
      <Banner icon="sparkles" title="Ranking" highlight={quarterLabel()} subtitle="Premiamos hacer bien el trabajo: vídeos aprobados, entregar a tiempo y superar tu propia media de views. No gana el que más seguidores tiene." />
      <div className="grid gap-3 sm:grid-cols-3">
        <Tile icon="sparkles" label="Tus puntos este trimestre" value={me?.points ?? 0} hint={failed ? "No disponible ahora mismo" : pos >= 0 ? `Puesto ${pos + 1} de ${rows.length}` : "Aún sin puntos este trimestre"} tone="brand" />
        <Tile icon="check" label="Vídeos aprobados este trimestre" value={me?.videos ?? 0} hint={`${me?.on_time ?? 0} campañas entregadas a tiempo`} tone="ok" />
        <Tile icon="clock" label="Cierra" value={quarterEnd()} hint="Los puntos vuelven a cero cada trimestre" />
      </div>
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Panel>
          <SectionTitle icon="referrals" aside={failed ? undefined : `${rows.length} creadores`}>Clasificación</SectionTitle>
          {failed ? <Notice tone="warn" title="No hemos podido cargar el ranking">Inténtalo de nuevo en unos minutos.</Notice> : <QuarterLeaderboard rows={rows} meId={s.userId} />}
          <p className="mt-3 text-[11px] text-dim">Del resto de creadores solo se ven el puesto, el nombre y los puntos. Tu desglose solo lo ves tú.</p>
        </Panel>
        <div className="space-y-6">
          {prizes.length > 0 && (
            <Panel>
              <SectionTitle icon="sparkles">Premios del trimestre</SectionTitle>
              <ol className="space-y-2 text-sm">
                {prizes.map(({ p, i }) => (
                  <li key={i} className="flex items-center gap-3 rounded-xl bg-white/[.03] px-3 py-2"><span className="text-xl" role="img" aria-label={`Puesto ${i + 1}`}>{["🥇", "🥈", "🥉"][i] ?? "🏅"}</span><span>{p}</span></li>
                ))}
              </ol>
            </Panel>
          )}
          <Panel>
            <SectionTitle icon="help">Cómo se suman los puntos</SectionTitle>
            <ul className="space-y-1.5 text-xs text-white/70">
              {RULES.map((r) => (
                <li key={r.text} className="flex items-start justify-between gap-3">
                  <span>• {r.text}</span>
                  <strong className={`shrink-0 ${r.negative ? "text-danger" : "text-white"}`}>{r.points}</strong>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[11px] text-dim">Cuentan los vídeos aprobados este trimestre. Solo aparecen en la clasificación los creadores con algún vídeo aprobado en el trimestre; los avisos y penalizaciones del trimestre restan.</p>
          </Panel>
        </div>
      </div>
    </>
  );
}

// Cierre del trimestre en hora de Madrid (#117).
const quarterEnd = () => quarterEndLabel();
