import type { ReactNode } from "react";
import { Notice, PageTitle } from "@/components/app/creator/ui";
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

const statusLabel = { pending: ["En revisión", "vz-app-tag-review"], reviewed: ["Revisado", "vz-app-tag-ok"], rejected: ["No válido", "vz-app-tag-danger"] } as const;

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

  // Estadísticas con el sistema Papel (web y app, diseño del 26/11/2026). Web: cifras en fila y dos columnas (subida y
  // grabaciones a la izquierda; audiencia y ganado por canción a la derecha). App: una columna en el orden del diseño.
  const uploadBlock = blocked ? (rejectedFinal ? <Notice tone="danger" title="Tu perfil no ha sido aprobado">{REJECTED_TEXT}</Notice> : <Notice tone="danger" title="Tu perfil está suspendido">{SUSPENDED_TEXT}</Notice>) : pendingCount >= 3 ? <Notice tone="info" title="Ya tienes 3 grabaciones pendientes">Espera a que las revisemos (o borra alguna) antes de subir otra.</Notice> : <StatsUploader userId={s.userId} />;

  return (
    <>
      <PageTitle title="Estadísticas" subtitle="Lo que has ganado y tu audiencia." />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4">
        <StatCard className="order-last col-span-2 md:order-none md:col-span-1" label="Mediana de views (30 días)" value={formatNumber(main?.median_views_30d)} hint={main ? `${platformLabel(main.platform)} · @${main.handle}` : "Conecta tu TikTok"} />
        <StatCard label="Ganado por vídeos" value={formatMoney(totals.cents)} hint={`${totals.paid} ${totals.paid === 1 ? "vídeo abonado" : "vídeos abonados"} a tu saldo`} />
        <StatCard label="Ganado en premios" value={formatMoney(bonusTotal)} hint="Bolsa de premios y bonus" />
      </div>

      <div className="mt-5 flex flex-col gap-5 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,310px)] md:items-start">
        <div className="contents md:block md:space-y-5">
          <section className="vz-app-card order-1 p-4 md:order-none md:p-6" aria-labelledby="subir-titulo">
            <h2 id="subir-titulo" className="text-lg font-extrabold tracking-tight">Sube tus estadísticas</h2>
            <p className="mt-1 text-sm text-muted">Los artistas ven de dónde es tu audiencia, su edad y su sexo, y así te eligen para las campañas que encajan contigo.</p>
            <ol className="mt-4 grid gap-3 md:grid-cols-3">
              {["Perfil → Herramientas del creador → Análisis", "Periodo: últimos 30 días", "Graba Visión general y Espectadores"].map((t, i) => (
                <li key={t} className="flex items-start gap-2.5 text-sm font-bold">
                  <span aria-hidden="true" className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full bg-brand text-[13px] font-extrabold text-on-brand">{i + 1}</span>
                  <span className="pt-0.5"><span className="sr-only">Paso {i + 1}: </span>{t}</span>
                </li>
              ))}
            </ol>
            <p className="mt-4 text-[13px] text-muted">{panel.stats_instructions}</p>
            <div className="mt-4">{uploadBlock}</div>
          </section>

          <section className="vz-app-card order-4 p-4 md:order-none md:p-5" aria-labelledby="grabaciones-titulo">
            <h2 id="grabaciones-titulo" className="mb-1 text-lg font-extrabold tracking-tight">Grabaciones enviadas</h2>
            {uploads?.length ? (
              <ul className="divide-y divide-border">
                {uploads.map((u) => {
                  const [label, cls] = statusLabel[u.status];
                  return (
                    <li key={u.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                      <div className="min-w-0 flex-1">
                        {/* El periodo lo indica el equipo al revisar; hasta entonces no se inventa (#116). */}
                        <p className="font-semibold">{u.period_start && u.period_end ? `Estadísticas del ${formatDateEs(u.period_start)} al ${formatDateEs(u.period_end)}` : u.status === "pending" ? "Grabación pendiente de revisar" : u.reviewed_at ? `Grabación revisada el ${formatDateEs(u.reviewed_at)}` : "Grabación"}</p>
                        <p className="text-xs text-muted">Enviado el {formatDateTimeEs(u.created_at)}{u.note ? ` · ${u.note}` : ""}{u.admin_note ? ` · Nota: ${u.admin_note}` : ""}</p>
                      </div>
                      <span className={`vz-app-tag ${cls}`}>{label}</span>
                      {u.status === "pending" && <DeleteUploadButton id={u.id} />}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-muted">Ninguna todavía.</p>
            )}
          </section>
        </div>

        <div className="contents md:block md:space-y-5">
          <section className="vz-app-card order-2 p-4 md:order-none md:p-5" aria-labelledby="audiencia-titulo">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <h2 id="audiencia-titulo" className="text-lg font-extrabold tracking-tight">Tu audiencia</h2>
              {audienceDate && <span className="text-xs text-muted">Datos del {formatDateEs(audienceDate)}</span>}
            </div>
            {audience ? (
              <div className="mt-3 space-y-4 text-sm">
                {stale && <Notice tone="warn" title="Estos datos tienen más de 60 días">Sube una grabación nueva para que los artistas vean tu audiencia actual.</Notice>}
                {audience.views_30d != null && <p className="text-foreground/80">Views en 30 días: <strong className="text-foreground">{formatNumber(audience.views_30d)}</strong></p>}
                {(audience.female_pct != null || audience.male_pct != null) && (
                  <div>
                    <p className="mb-1 text-xs font-semibold text-muted">Sexo</p>
                    <div className="flex h-3 overflow-hidden rounded-full bg-foreground/[0.07]" aria-hidden>
                      <span className="bg-brand" style={{ width: `${audience.female_pct ?? 0}%` }} />
                      <span className="bg-foreground/10" style={{ width: `${audience.male_pct ?? 0}%` }} />
                    </div>
                    <p className="mt-1 text-xs text-muted">Mujeres {audience.female_pct ?? 0} % · Hombres {audience.male_pct ?? 0} %</p>
                  </div>
                )}
                {audience.ages && <Bars title="Edad" data={audience.ages} color="bg-brand" />}
                {audience.countries && <Bars title="Países" data={audience.countries} color="bg-ok" sorted />}
              </div>
            ) : (
              <p className="mt-1 text-sm text-muted">Cuando revisemos tu grabación verás sexo, edad y países.</p>
            )}
          </section>

          <section className="vz-app-card order-3 p-4 md:order-none md:p-5" aria-labelledby="cancion-titulo">
            <h2 id="cancion-titulo" className="text-lg font-extrabold tracking-tight">Ganado por canción</h2>
            {rows.length ? (
              // Columna estrecha: canción y total; debajo, campaña, vídeos, precio fijo y bonus (el desglose de antes).
              <ul className="mt-2 divide-y divide-border">
                {rows.map((r) => (
                  <li key={r.sound + "|" + r.campaign} className="flex items-start gap-3 py-2.5 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{r.sound}</p>
                      <p className="text-xs text-muted">{r.campaign} · {r.videos} {r.videos === 1 ? "vídeo" : "vídeos"} · fijo {formatMoney(r.fixed_cents)}{r.bonus_cents ? <> · <span className="text-ok">bonus +{formatMoney(r.bonus_cents)}</span></> : null}</p>
                    </div>
                    <span className="shrink-0 whitespace-nowrap font-bold tabular-nums">{formatMoney(r.fixed_cents + r.bonus_cents)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-muted">Cuando te aprueben vídeos, aquí verás cuánto has ganado con cada una.</p>
            )}
          </section>
        </div>

        <div className="order-5 md:col-span-2">
          <Notice tone="info" title="¿Por qué lo pedimos?">Los artistas buscan audiencia real. Con tus estadísticas saben de dónde son tus views (la mayoría, de {audienceLabel ?? "tu país"}), con qué edad y sexo, y te eligen para las campañas que encajan contigo. Tu precio no cambia: sale de tus views.</Notice>
        </div>
      </div>
    </>
  );
}

/** Cifra del diseño: etiqueta 13 px, número grande y, debajo y en pequeño, de dónde sale. */
function StatCard({ label, value, hint, className = "" }: { label: string; value: ReactNode; hint?: string; className?: string }) {
  return (
    <div className={`vz-app-card p-4 md:px-5 ${className}`}>
      <p className="text-[13px] text-muted">{label}</p>
      <p className="mt-1 text-2xl font-extrabold tabular-nums tracking-tight">{value}</p>
      {hint && <p className="mt-0.5 truncate text-xs text-muted">{hint}</p>}
    </div>
  );
}

/** `sorted`: de mayor a menor (países); sin él, en el orden guardado (franjas de edad). */
function Bars({ title, data, color, sorted = false }: { title: string; data: Record<string, number>; color: string; sorted?: boolean }) {
  const rows = sorted ? Object.entries(data).sort((a, b) => b[1] - a[1]) : Object.entries(data);
  return (
    <div>
      <p className="mb-1 text-xs font-semibold text-muted">{title}</p>
      <ul className="space-y-1">
        {rows.map(([k, v]) => (
          <li key={k} className="flex items-center gap-2 text-xs"><span className="w-12 text-muted">{k}</span><span className="h-2 flex-1 overflow-hidden rounded-full bg-foreground/[0.07]" aria-hidden><span className={`block h-full ${color}`} style={{ width: `${v}%` }} /></span><span className="w-10 text-right">{v} %</span></li>
        ))}
      </ul>
    </div>
  );
}
