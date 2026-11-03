import { Banner, Panel, SectionTitle, Tile } from "@/components/app/creator/ui";
import { QuarterLeaderboard } from "@/components/app/creator/Leaderboard";
import { requireRole } from "@/lib/auth";
import { getPanelContent } from "@/lib/config";
import { POINTS, quarterLabel, quarterRanking } from "@/lib/ranking";

export default async function CreatorRanking() {
  const s = await requireRole("creator");
  const [rows, panel] = await Promise.all([quarterRanking(), getPanelContent()]);
  const me = rows.find((r) => r.creator_id === s.userId);
  const pos = rows.findIndex((r) => r.creator_id === s.userId);
  const prizes = panel.ranking_prizes.filter(Boolean);
  return (
    <>
      <Banner icon="sparkles" title="Ranking" highlight={quarterLabel()} subtitle="Premiamos hacer bien el trabajo: entregar a tiempo, cumplir el brief y superar tu propia media. No gana el que más seguidores tiene." />
      <div className="grid gap-3 sm:grid-cols-3">
        <Tile icon="sparkles" label="Tus puntos" value={me?.points ?? 0} hint={pos >= 0 ? `Puesto ${pos + 1} de ${rows.length}` : "Aún sin puntos este trimestre"} tone="brand" />
        <Tile icon="check" label="Vídeos aprobados" value={me?.videos ?? 0} hint={`${me?.on_time ?? 0} entregados a tiempo`} tone="ok" />
        <Tile icon="clock" label="Cierra" value={quarterEnd()} hint="Los puntos vuelven a cero cada trimestre" />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <Panel>
          <SectionTitle icon="referrals" aside={`${rows.length} creadores`}>Clasificación</SectionTitle>
          <QuarterLeaderboard rows={rows} meId={s.userId} showDetail />
        </Panel>
        <div className="space-y-6">
          {prizes.length > 0 && (
            <Panel>
              <SectionTitle icon="sparkles">Premios del trimestre</SectionTitle>
              <ol className="space-y-2 text-sm">
                {prizes.map((p, i) => (
                  <li key={i} className="flex items-center gap-3 rounded-xl bg-white/[.03] px-3 py-2"><span className="text-xl">{["🥇", "🥈", "🥉"][i] ?? "🏅"}</span><span>{p}</span></li>
                ))}
              </ol>
            </Panel>
          )}
          <Panel>
            <SectionTitle icon="help">Cómo se suman los puntos</SectionTitle>
            <ul className="space-y-1.5 text-xs text-white/65">
              <li>• Vídeo aprobado: <strong className="text-white">+{POINTS.approved_video}</strong></li>
              <li>• Primer vídeo de una campaña dentro del plazo: <strong className="text-white">+{POINTS.on_time}</strong></li>
              <li>• Views por encima de <em>tu</em> media (no de la de otros): hasta <strong className="text-white">+{POINTS.views_ratio_max}</strong> por vídeo</li>
              <li>• Campaña terminada con vídeos aprobados: <strong className="text-white">+{POINTS.campaign_done}</strong></li>
              <li>• Cada 3 vídeos seguidos sin incidencias: <strong className="text-white">+{POINTS.streak_bonus}</strong></li>
              <li>• Aviso: <strong className="text-danger">{POINTS.warning}</strong> · Penalización: <strong className="text-danger">{POINTS.penalty}</strong></li>
            </ul>
          </Panel>
        </div>
      </div>
    </>
  );
}

function quarterEnd() {
  const d = new Date();
  const q = Math.floor(d.getMonth() / 3) * 3 + 3;
  const end = new Date(d.getFullYear(), q, 0);
  return end.toLocaleDateString("es-ES", { day: "numeric", month: "short" });
}
