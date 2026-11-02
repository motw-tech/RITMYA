import { Icon } from "@/components/app/icons";
import { Banner, EmptyState, Notice, Panel, SectionTitle, Tile } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getPanelContent } from "@/lib/config";
import { getMyCreator, primaryAccount } from "@/lib/creators";
import { bySound, getMyEarnings } from "@/lib/money";
import { AUDIENCE_COUNTRIES, formatEur, formatNumber } from "@/lib/pricing";
import { createClient } from "@/lib/supabase/server";
import { DeleteUploadButton, StatsUploader } from "./StatsUploader";

const statusLabel = { pending: ["En revisión", "bg-warn/15 text-warn"], reviewed: ["Revisado", "bg-ok/15 text-ok"], rejected: ["No válido", "bg-danger/15 text-danger"] } as const;

type Audience = { views_30d?: number; female_pct?: number; male_pct?: number; ages?: Record<string, number>; countries?: Record<string, number> } | null;

export default async function CreatorStats() {
  const s = await requireRole("creator");
  const [bundle, panel, money, supabase] = await Promise.all([getMyCreator(s.userId), getPanelContent(), getMyEarnings(s.userId), createClient()]);
  const { data: uploads } = await supabase.from("stats_uploads").select("*").eq("creator_id", s.userId).order("created_at", { ascending: false });
  const main = bundle ? primaryAccount(bundle.accounts) : null;
  const rows = bySound(money.earnings);
  const fixedTotal = rows.reduce((a, r) => a + r.fixed_cents, 0);
  const bonusTotal = rows.reduce((a, r) => a + r.bonus_cents, 0);
  const latestReviewed = uploads?.find((u) => u.status === "reviewed" && u.audience);
  const audience = (latestReviewed?.audience ?? null) as Audience;
  const audienceLabel = AUDIENCE_COUNTRIES.find(([c]) => c === bundle?.creator.audience_country)?.[1] ?? bundle?.creator.audience_country;

  return (
    <>
      <Banner icon="stats" title="Tus" highlight="estadísticas" subtitle="Lo que has ganado por cada sound y la audiencia que vemos en tu TikTok. Cuanto más verificada, mejor precio." />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile icon="stats" label="Views medias (30 días)" value={formatNumber(main?.median_views_30d)} hint={main ? `@${main.handle}` : "Vincula tu TikTok"} />
        <Tile icon="referrals" label="Audiencia principal" value={audienceLabel ?? "—"} hint={`Factor × ${Number(bundle?.creator.audience_factor ?? 1).toLocaleString("es-ES")}`} />
        <Tile icon="money" label="Ganado por vídeos" value={formatEur(fixedTotal)} hint={`${rows.reduce((a, r) => a + r.videos, 0)} vídeos aprobados`} tone="brand" />
        <Tile icon="sparkles" label="Ganado en bonus" value={formatEur(bonusTotal)} hint="Por superar el objetivo de views" tone="ok" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.1fr_1fr]">
        <Panel>
          <SectionTitle icon="upload">Sube tus estadísticas de los últimos 30 días</SectionTitle>
          <p className="mb-4 text-sm text-white/60">{panel.stats_instructions}</p>
          <ol className="mb-5 grid gap-2 text-xs text-white/60 sm:grid-cols-3">
            {["Perfil → Herramientas del creador → Análisis", "Periodo: últimos 30 días", "Graba Visión general y Espectadores (sexo, edad, países)"].map((t, i) => (
              <li key={t} className="flex items-start gap-2 rounded-lg border border-white/10 px-3 py-2">
                <span className="vz-step-num shrink-0" style={{ width: 22, height: 22, fontSize: 11 }}>{i + 1}</span>
                <span>{t}</span>
              </li>
            ))}
          </ol>
          <StatsUploader userId={s.userId} />
        </Panel>

        <Panel>
          <SectionTitle icon="referrals">Tu audiencia</SectionTitle>
          {audience ? (
            <div className="space-y-4 text-sm">
              {audience.views_30d != null && <p className="text-white/70">Views en 30 días: <strong className="text-white">{formatNumber(audience.views_30d)}</strong></p>}
              {(audience.female_pct != null || audience.male_pct != null) && (
                <div>
                  <p className="mb-1 text-xs uppercase tracking-wide text-white/45">Sexo</p>
                  <div className="flex h-3 overflow-hidden rounded-full bg-white/10">
                    <span className="bg-brand" style={{ width: `${audience.female_pct ?? 0}%` }} />
                    <span className="bg-white/40" style={{ width: `${audience.male_pct ?? 0}%` }} />
                  </div>
                  <p className="mt-1 text-xs text-white/60">Mujeres {audience.female_pct ?? 0} % · Hombres {audience.male_pct ?? 0} %</p>
                </div>
              )}
              {audience.ages && (
                <div>
                  <p className="mb-1 text-xs uppercase tracking-wide text-white/45">Edad</p>
                  <ul className="space-y-1">
                    {Object.entries(audience.ages).map(([k, v]) => (
                      <li key={k} className="flex items-center gap-2 text-xs"><span className="w-12 text-white/60">{k}</span><span className="h-2 flex-1 overflow-hidden rounded-full bg-white/10"><span className="block h-full bg-brand" style={{ width: `${v}%` }} /></span><span className="w-10 text-right">{v} %</span></li>
                    ))}
                  </ul>
                </div>
              )}
              {audience.countries && (
                <div>
                  <p className="mb-1 text-xs uppercase tracking-wide text-white/45">Países</p>
                  <ul className="space-y-1">
                    {Object.entries(audience.countries).map(([k, v]) => (
                      <li key={k} className="flex items-center gap-2 text-xs"><span className="w-12 text-white/60">{k}</span><span className="h-2 flex-1 overflow-hidden rounded-full bg-white/10"><span className="block h-full bg-ok" style={{ width: `${v}%` }} /></span><span className="w-10 text-right">{v} %</span></li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <EmptyState icon="stats" title="Aún no tenemos tu audiencia" text="Cuando revisemos tu grabación, aquí verás sexo, edad y países de quien te ve, y ajustaremos tu precio si hace falta." />
          )}
        </Panel>
      </div>

      <Panel className="mt-6">
        <SectionTitle icon="money" aside={rows.length ? `${rows.length} sounds` : undefined}>Ganancias por sound</SectionTitle>
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-white/45">
                <tr><th className="py-2">Sound</th><th>Campaña</th><th className="text-right">Vídeos</th><th className="text-right">Precio fijo</th><th className="text-right">Bonus</th><th className="text-right">Total</th></tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {rows.map((r) => (
                  <tr key={r.sound + r.campaign}>
                    <td className="py-2 font-medium">{r.sound}</td>
                    <td className="text-white/60">{r.campaign}</td>
                    <td className="text-right">{r.videos}</td>
                    <td className="text-right">{formatEur(r.fixed_cents)}</td>
                    <td className="text-right text-ok">{r.bonus_cents ? `+${formatEur(r.bonus_cents)}` : "—"}</td>
                    <td className="text-right font-semibold">{formatEur(r.fixed_cents + r.bonus_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon="campaigns" title="Todavía no has cobrado por ningún sound" text="Cuando te aprueben vídeos en una campaña, aquí verás cuánto has ganado con cada canción: precio fijo + bonus." />
        )}
      </Panel>

      <Panel className="mt-6">
        <SectionTitle icon="videos">Grabaciones enviadas</SectionTitle>
        {uploads?.length ? (
          <ul className="divide-y divide-white/10">
            {uploads.map((u) => {
              const [label, cls] = statusLabel[u.status];
              return (
                <li key={u.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                  <Icon name="videos" size={18} className="text-white/40" />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">Estadísticas del {u.period_start ? new Date(u.period_start).toLocaleDateString("es-ES") : "—"} al {u.period_end ? new Date(u.period_end).toLocaleDateString("es-ES") : "—"}</p>
                    <p className="text-xs text-white/50">Enviado el {new Date(u.created_at).toLocaleString("es-ES")}{u.note ? ` · ${u.note}` : ""}{u.admin_note ? ` · Nota: ${u.admin_note}` : ""}</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${cls}`}>{label}</span>
                  {u.status !== "reviewed" && <DeleteUploadButton id={u.id} />}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-white/50">Ninguna todavía.</p>
        )}
      </Panel>

      <div className="mt-6">
        <Notice tone="info" title="¿Por qué lo pedimos?">Los artistas pagan por audiencia real. Si vemos que la mayoría de tus views son de {audienceLabel ?? "tu país"}, con la edad y el sexo que buscan, tu precio sube y recibes más campañas.</Notice>
      </div>
    </>
  );
}
