import Link from "next/link";
import { Card, Empty, PageTitle } from "@/components/app/ui";
import { FilterPills } from "@/components/app/Pagination";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPanelContent } from "@/lib/config";
import { hasPermission } from "@/lib/admin-permissions";
import { must } from "@/lib/must";
import { formatMoney } from "@/lib/pricing";
import { formatDateEs } from "@/lib/dates";
import { RULES, closedQuarterRanking, quarterRanking } from "@/lib/ranking";
import { madridQuarter, previousQuarter, type Quarter } from "@/lib/ranking-rules";
import { z } from "@/lib/validation";
import { prizeAmountEur, prizeDescription, quarterFromKey, quarterNameEs } from "./prize";
import { AwardPrizeForm } from "./AwardPrizeForm";

const sp = z.object({ t: z.string().regex(/^\d{4}-Q[1-4]$/).optional().catch(undefined) });

/**
 * Ranking de creadores para el admin (#346): la misma clasificación que ven los creadores (función creator_ranking y
 * reglas de src/lib/ranking-rules.ts), del trimestre en curso y de los anteriores (con la foto guardada al cerrar),
 * y la entrega de los premios configurados en «Textos del panel» como bonus con rastro en Actividad.
 */
export default async function AdminRankingPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireRole("admin");
  const f = sp.parse(await searchParams);
  const current = madridQuarter();
  const quarters: Quarter[] = [current];
  for (let i = 0; i < 4; i++) quarters.push(previousQuarter(quarters[quarters.length - 1].start));
  const q = (f.t && quarterFromKey(f.t)) || current;
  const closed = q.start.getTime() < current.start.getTime();
  const [rows, panel] = await Promise.all([closed ? closedQuarterRanking(q) : quarterRanking(), getPanelContent()]);
  // Cada premio va con su puesto: uno vacío en medio deja ese puesto sin premio (no corre los siguientes).
  const allPrizes = panel.ranking_prizes.map((p) => (p ?? "").trim());
  const prizes = allPrizes.slice(0, allPrizes.reduce((n, p, i) => (p ? i + 1 : n), 0));
  const winners = rows.slice(0, prizes.length);
  // Premios ya entregados: bonus con el motivo del premio de ese trimestre (no cancelados).
  const delivered = new Map<string, { status: string; amount_cents: number; created_at: string }>();
  if (closed && winners.length) {
    const res = await createAdminClient()
      .from("earnings")
      .select("creator_id, description, status, amount_cents, created_at")
      .eq("kind", "bonus")
      .in("creator_id", winners.map((w) => w.creator_id))
      .in("description", winners.map((_, i) => prizeDescription(q, i + 1)))
      .neq("status", "cancelled");
    for (const e of must(res, "premios entregados") ?? []) delivered.set(`${e.creator_id}|${e.description}`, e);
  }
  const canPay = hasPermission(s.profile, "money.adjust");

  return (
    <>
      <PageTitle title="Ranking de creadores" intro="La misma clasificación que ven los creadores: puntos por vídeos aprobados, entregas a tiempo y views sobre su propia media. Al cerrar el trimestre, entrega aquí los premios configurados en «Textos del panel»." />
      <div className="mb-4">
        <FilterPills base="/app/admin/ranking" params={{}} name="t" value={q.key} options={quarters.map((x) => [x.key, `${quarterNameEs(x)}${x.key === current.key ? " (en curso)" : ""}`] as [string, string])} label="Trimestre" />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          {!rows.length ? (
            <Empty title={`Nadie en el ranking de ${quarterNameEs(q)}`} text="Solo aparecen los creadores con algún vídeo aprobado en el trimestre." />
          ) : (
            <div className="overflow-x-auto rounded-[var(--radius-card)] border border-border bg-surface">
              <table className="w-full text-sm">
                <caption className="sr-only">Clasificación de {quarterNameEs(q)}</caption>
                <thead className="bg-background text-left text-xs uppercase tracking-wide text-muted">
                  <tr><th className="px-4 py-3">Puesto</th><th className="px-4 py-3">Creador</th><th className="px-4 py-3 text-right">Puntos</th><th className="px-4 py-3 text-right">Vídeos</th><th className="px-4 py-3 text-right">A tiempo</th><th className="px-4 py-3 text-right">Avisos</th><th className="px-4 py-3">Premio</th></tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.slice(0, 100).map((r, i) => {
                    const prize = prizes[i];
                    const done = prize ? delivered.get(`${r.creator_id}|${prizeDescription(q, i + 1)}`) : undefined;
                    return (
                      <tr key={r.creator_id} className="align-top hover:bg-background/60">
                        <td className="px-4 py-3 font-semibold">{i + 1}</td>
                        <td className="px-4 py-3"><Link href={`/app/admin/creadores/${r.creator_id}`} className="font-medium text-brand hover:underline">{r.name}</Link></td>
                        <td className="px-4 py-3 text-right font-semibold">{r.points}</td>
                        <td className="px-4 py-3 text-right">{r.videos}</td>
                        <td className="px-4 py-3 text-right">{r.on_time}</td>
                        <td className={`px-4 py-3 text-right ${r.strikes ? "text-danger" : ""}`}>{r.strikes}</td>
                        <td className="px-4 py-3 text-xs">
                          {!prize ? (
                            <span className="text-muted">—</span>
                          ) : done ? (
                            <span className="text-ok">{prize} · entregado {formatMoney(done.amount_cents)} el {formatDateEs(done.created_at)}</span>
                          ) : !closed ? (
                            <span className="text-muted">{prize} · se entrega al cerrar el trimestre</span>
                          ) : canPay ? (
                            <AwardPrizeForm quarter={q.key} position={i + 1} creatorId={r.creator_id} creatorName={r.name} prize={prize} defaultEur={prizeAmountEur(prize)} />
                          ) : (
                            <span className="text-muted">{prize} · pendiente (hace falta «Mover dinero»)</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {rows.length > 100 && <p className="help mt-2">Se muestran los 100 primeros de {rows.length}.</p>}
        </div>
        <div className="min-w-0 space-y-4">
          <Card title="Premios del trimestre">
            {prizes.length ? (
              <ol className="list-decimal space-y-1 pl-5 text-sm">{prizes.map((p, i) => <li key={i}>{p || <span className="text-muted">Sin premio</span>}</li>)}</ol>
            ) : (
              <p className="text-sm text-muted">No hay premios configurados.</p>
            )}
            <p className="help mt-2">Se cambian en <Link href="/app/admin/panel" className="text-brand hover:underline">Textos del panel</Link>. Entregar un premio crea un bonus disponible para el creador, pagado por Ritmya, con el motivo «{prizeDescription(q, 1)}», y queda en Actividad.</p>
          </Card>
          <Card title="Cómo se suman los puntos">
            <ul className="space-y-1.5 text-xs">
              {RULES.map((r) => (
                <li key={r.text} className="flex items-start justify-between gap-3">
                  <span className="text-muted">{r.text}</span>
                  <strong className={`shrink-0 ${r.negative ? "text-danger" : ""}`}>{r.points}</strong>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
