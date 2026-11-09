import { Icon } from "@/components/app/icons";
import { Banner, EmptyState, Notice, Panel, SectionTitle, Tile } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getPanelContent } from "@/lib/config";
import { getMyCreator, primaryAccount } from "@/lib/creators";
import { bySound, getEarningBreakdown, getVideoTotals, totalByKind } from "@/lib/money";
import { AUDIENCE_COUNTRIES, formatMoney, formatNumber } from "@/lib/pricing";
import { platformLabel } from "@/lib/platforms";
import { createClient } from "@/lib/supabase/server";
import { DeleteUploadButton, StatsUploader } from "./StatsUploader";
import { formatDateEs, formatDateTimeEs } from "@/lib/dates";
import { isRejectedFinal, REJECTED_TEXT, SUSPENDED_TEXT } from "@/lib/creator/server";

const statusLabel = { pending: ["En revisión", "bg-warn/15 text-warn"], reviewed: ["Revisado", "bg-ok/15 text-ok"], rejected: ["No válido", "bg-danger/15 text-danger"] } as const;

type Audience = { views_30d?: number; female_pct?: number; male_pct?: number; ages?: Record<string, number>; countries?: Record<string, number> } | null;

/** ¿Tiene la fecha más de N días? */
const olderThan = (d: string, days: number) => Date.now() - new Date(d).getTime() > days * 86400000;

export const metadata = { title: "Estadísticas" };

export default async function CreatorStats() {
  const s = await requireRole("creator");
  // Totales agregados en SQL, sin el tope de 500 movimientos (#auditoría I10).
  const [bundle, panel, groups, totals, supabase] = await Promise.all([getMyCreator(s.userId), getPanelContent(), getEarningBreakdown(s.userId), getVideoTotals(s.userId), createClient()]);
  const { data: uploads, error: uploadsError } = await supabase.from("stats_uploads").select("*").eq("creator_id", s.userId).order("created_at", { ascending: false });
  // Si falla la lectura, lanza (error.tsx) en vez de decir que no has subido ninguna grabación.
  if (uploadsError) throw new Error("No se han podido leer tus grabaciones de estadísticas.");
  const main = bundle ? primaryAccount(bundle.accounts) : null;
  const rows = bySound(groups);
  const bonusTotal = totalByKind(groups, "bonus");
  const latestReviewed = uploads?.find((u) => u.status === "reviewed" && u.audience);
  const audience = (latestReviewed?.audience ?? null) as Audience;
  // Fecha de los datos de audiencia: el periodo que indicó el equipo o, si no, cuándo se revisó (#116).
  const audienceDate = latestReviewed?.period_end ?? latestReviewed?.reviewed_at ?? null;
  const stale = audienceDate ? olderThan(audienceDate, 60) : false;
  const audienceLabel = AUDIENCE_COUNTRIES.find(([c]) => c === bundle?.creator.audience_country)?.[1] ?? bundle?.creator.audience_country;
  const pendingCount = (uploads ?? []).filter((u) => u.status === "pending").length;
  // Suspendido o rechazado definitivamente no puede subir grabaciones: se le explica, como en «Cuentas vinculadas».
  const rejectedFinal = isRejectedFinal(bundle?.creator);
  const blocked = bundle?.creator.review_status === "suspended" || rejectedFinal;

  return (
    <>
      <Banner icon="stats" title="Tus" highlight="estadísticas" subtitle="Lo que has ganado por cada sound y la audiencia que vemos en tus cuentas. Cuanto más verificada, mejor precio." />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile icon="stats" label="Mediana de views (30 días)" value={formatNumber(main?.median_views_30d)} hint={main ? `${platformLabel(main.platform)} · @${main.handle}` : "Vincula una cuenta"} />
        <Tile icon="referrals" label="Audiencia principal" value={audienceLabel ?? "—"} hint={`Factor × ${Number(bundle?.creator.audience_factor ?? 1).toLocaleString("es-ES")}`} />
        <Tile icon="money" label="Ganado por vídeos" value={formatMoney(totals.cents)} hint={`${totals.paid} vídeos abonados a tu saldo`} tone="brand" />
        <Tile icon="sparkles" label="Ganado en premios" value={formatMoney(bonusTotal)} hint="Bolsa de premios (y bonus de campañas anteriores)" tone="ok" />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Panel>
          <SectionTitle icon="upload">Sube tus estadísticas de los últimos 30 días</SectionTitle>
          <p className="mb-4 text-sm text-subtle">{panel.stats_instructions}</p>
          <ol className="mb-5 grid gap-2 text-xs text-subtle sm:grid-cols-3">
            {["Perfil → Herramientas del creador → Análisis", "Periodo: últimos 30 días", "Graba Visión general y Espectadores (sexo, edad, países)"].map((t, i) => (
              <li key={t} className="flex items-start gap-2 rounded-lg border border-white/10 px-3 py-2">
                <span className="vz-step-num shrink-0" style={{ width: 22, height: 22, fontSize: 11 }}>{i + 1}</span>
                <span>{t}</span>
              </li>
            ))}
          </ol>
          {blocked ? (rejectedFinal ? <Notice tone="danger" title="Tu perfil no ha sido aprobado">{REJECTED_TEXT}</Notice> : <Notice tone="danger" title="Tu perfil está suspendido">{SUSPENDED_TEXT}</Notice>) : pendingCount >= 3 ? <Notice tone="info" title="Ya tienes 3 grabaciones pendientes">Espera a que las revisemos (o borra alguna) antes de subir otra.</Notice> : <StatsUploader userId={s.userId} />}
        </Panel>

        <Panel>
          <SectionTitle icon="referrals" aside={audienceDate ? `Datos del ${formatDateEs(audienceDate)}` : undefined}>Tu audiencia</SectionTitle>
          {audience ? (
            <div className="space-y-4 text-sm">
              {stale && <Notice tone="warn" title="Estos datos tienen más de 60 días">Sube una grabación nueva para que tu precio refleje tu audiencia actual.</Notice>}
              {audience.views_30d != null && <p className="text-white/75">Views en 30 días: <strong className="text-white">{formatNumber(audience.views_30d)}</strong></p>}
              {(audience.female_pct != null || audience.male_pct != null) && (
                <div>
                  <p className="mb-1 text-xs uppercase tracking-wide text-dim">Sexo</p>
                  <div className="flex h-3 overflow-hidden rounded-full bg-white/10" aria-hidden>
                    <span className="bg-brand" style={{ width: `${audience.female_pct ?? 0}%` }} />
                    <span className="bg-white/40" style={{ width: `${audience.male_pct ?? 0}%` }} />
                  </div>
                  <p className="mt-1 text-xs text-subtle">Mujeres {audience.female_pct ?? 0} % · Hombres {audience.male_pct ?? 0} %</p>
                </div>
              )}
              {audience.ages && <Bars title="Edad" data={audience.ages} color="bg-brand" />}
              {audience.countries && <Bars title="Países" data={audience.countries} color="bg-ok" sorted />}
            </div>
          ) : (
            <EmptyState icon="stats" title="Aún no tenemos tu audiencia" text="Cuando revisemos tu grabación, aquí verás sexo, edad y países de quien te ve, y ajustaremos tu precio si hace falta." />
          )}
        </Panel>
      </div>

      <Panel className="mt-6">
        <SectionTitle icon="money" aside={rows.length ? `${rows.length} filas` : undefined}>Ganancias por sound y campaña</SectionTitle>
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-dim">
                <tr><th scope="col" className="py-2">Sound</th><th scope="col">Campaña</th><th scope="col" className="text-right">Vídeos</th><th scope="col" className="text-right">Precio fijo</th><th scope="col" className="text-right">Bonus</th><th scope="col" className="text-right">Total</th></tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {rows.map((r) => (
                  <tr key={r.sound + "|" + r.campaign}>
                    <td className="py-2 font-medium">{r.sound}</td>
                    <td className="text-subtle">{r.campaign}</td>
                    <td className="text-right">{r.videos}</td>
                    <td className="text-right">{formatMoney(r.fixed_cents)}</td>
                    <td className="text-right text-ok">{r.bonus_cents ? `+${formatMoney(r.bonus_cents)}` : "—"}</td>
                    <td className="text-right font-semibold">{formatMoney(r.fixed_cents + r.bonus_cents)}</td>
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
                  <Icon name="videos" size={18} className="text-dim" />
                  <div className="min-w-0 flex-1">
                    {/* El periodo lo indica el equipo al revisar; hasta entonces no se inventa (#116). */}
                    <p className="font-medium">{u.period_start && u.period_end ? `Estadísticas del ${formatDateEs(u.period_start)} al ${formatDateEs(u.period_end)}` : u.status === "pending" ? "Grabación pendiente de revisar" : u.reviewed_at ? `Grabación revisada el ${formatDateEs(u.reviewed_at)}` : "Grabación"}</p>
                    <p className="text-xs text-subtle">Enviado el {formatDateTimeEs(u.created_at)}{u.note ? ` · ${u.note}` : ""}{u.admin_note ? ` · Nota: ${u.admin_note}` : ""}</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${cls}`}>{label}</span>
                  {u.status === "pending" && <DeleteUploadButton id={u.id} />}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-subtle">Ninguna todavía.</p>
        )}
      </Panel>

      <div className="mt-6">
        <Notice tone="info" title="¿Por qué lo pedimos?">Los artistas pagan por audiencia real. Si vemos que la mayoría de tus views son de {audienceLabel ?? "tu país"}, con la edad y el sexo que buscan, tu precio sube y recibes más campañas.</Notice>
      </div>
    </>
  );
}

/** `sorted`: de mayor a menor (países); sin él, en el orden guardado (franjas de edad). */
function Bars({ title, data, color, sorted = false }: { title: string; data: Record<string, number>; color: string; sorted?: boolean }) {
  const rows = sorted ? Object.entries(data).sort((a, b) => b[1] - a[1]) : Object.entries(data);
  return (
    <div>
      <p className="mb-1 text-xs uppercase tracking-wide text-dim">{title}</p>
      <ul className="space-y-1">
        {rows.map(([k, v]) => (
          <li key={k} className="flex items-center gap-2 text-xs"><span className="w-12 text-subtle">{k}</span><span className="h-2 flex-1 overflow-hidden rounded-full bg-white/10" aria-hidden><span className={`block h-full ${color}`} style={{ width: `${v}%` }} /></span><span className="w-10 text-right">{v} %</span></li>
        ))}
      </ul>
    </div>
  );
}
