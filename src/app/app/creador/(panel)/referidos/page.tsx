import { Banner, EmptyState, Notice, Panel, SectionTitle, StatusPill, statusText, Tile } from "@/components/app/creator/ui";
import { isAppRequest } from "@/lib/in-app";
import { AppShare } from "./AppShare";
import { requireRole } from "@/lib/auth";
import { getCommissions } from "@/lib/config";
import { getMyCreator } from "@/lib/creators";
import { getEarningBreakdown, referralBySource, totalByKind } from "@/lib/money";
import { formatMoney } from "@/lib/pricing";
import { referralLink } from "@/lib/referrals";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";
import { ShareLink } from "./ShareLink";
import { formatDateEs } from "@/lib/dates";

const pct = (n: number) => n.toLocaleString("es-ES", { maximumFractionDigits: 2 }) + " %";

export const metadata = { title: "Referidos" };

/** «sus 3 primeras campañas» o «todas sus campañas» (0 = sin límite). */
const campaigns = (n: number) => (n > 0 ? `${n === 1 ? "su primera campaña" : `sus ${n} primeras campañas`}` : "todas sus campañas");

export default async function CreatorReferrals() {
  const s = await requireRole("creator");
  // Totales agregados en SQL, sin el tope de 500 movimientos (#auditoría I10).
  const [bundle, commissions, groups] = await Promise.all([getMyCreator(s.userId), getCommissions(), getEarningBreakdown(s.userId)]);
  const code = bundle?.creator.referral_code ?? "";
  // Los referidos se leen con la clave de servicio: la RLS no deja ver fichas ajenas, y aquí solo mostramos nombre y estado.
  const admin = createAdminClient();
  const { data: rows, error } = await admin.from("creators").select("user_id, display_name, review_status, review_note, referred_at").eq("referred_by", s.userId).order("referred_at", { ascending: false });
  // Si falla la lectura, lanza (error.tsx) en vez de decir «todavía no has invitado a nadie».
  if (error) {
    reportError("referidos: invitados", error, { userId: s.userId });
    throw new Error("No se han podido leer tus invitados.");
  }
  // Invitados que se dieron de baja (cuenta anonimizada, con la marca de removeCreatorAccount): siguen en la lista por
  // lo que ya te generaron, pero no cuentan como invitados.
  const referred = (rows ?? []).map((r) => ({ ...r, gone: r.review_status === "suspended" && r.review_note === "Cuenta dada de baja" }));
  const active = referred.filter((r) => !r.gone);
  // Puesto de cada invitado por fecha de alta (el mismo orden que usa la comisión): 1–5 al primer %, 6+ al segundo.
  const rank = new Map([...referred].sort((a, b) => (a.referred_at ?? "").localeCompare(b.referred_at ?? "")).map((r, i) => [r.user_id, i + 1]));
  const refTotal = totalByKind(groups, "referral");
  const bySource = referralBySource(groups);

  // App de iOS (diseño del 19/11/2026): el % que gana, cuánto le falta para el siguiente tramo, sus cifras y el enlace.
  if (await isAppRequest()) {
    const n = referred.length;
    const goal = commissions.referral_creator_first_n + 1;
    const top = n >= commissions.referral_creator_first_n;
    const nowPct = top ? commissions.referral_creator_top_pct : commissions.referral_creator_pct;
    return (
      <>
        <h1 className="vz-app-h1 mb-4">Invita y gana</h1>
        <div className="vz-app-dark px-5 py-5">
          <p className="flex items-baseline gap-2"><span className="text-[44px] font-extrabold leading-none tracking-tight text-brand">{pct(nowPct)}</span><span className="text-sm text-white/80">de lo que cobren</span></p>
          <p className="mt-3 text-sm text-white/80">
            {top
              ? `Tus nuevos invitados ya cuentan al ${pct(commissions.referral_creator_top_pct)}${commissions.referral_creator_top_campaigns > 0 ? ` en ${campaigns(commissions.referral_creator_top_campaigns)}` : ""}.`
              : `En ${campaigns(commissions.referral_creator_campaigns)}. Desde tu ${goal}.º invitado, ${pct(commissions.referral_creator_top_pct)}.`}
          </p>
          {!top && (
            <>
              <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/15" aria-hidden="true"><div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, (n / goal) * 100)}%` }} /></div>
              <p className="mt-2 text-xs text-white/75">{n} de {goal} para subir al {pct(commissions.referral_creator_top_pct)}</p>
            </>
          )}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <div className="vz-app-card px-4 py-3"><p className="text-sm text-muted">Invitados</p><p className="text-2xl font-extrabold tabular-nums">{active.length}</p></div>
          <div className="vz-app-card px-4 py-3"><p className="text-sm text-muted">Ganado</p><p className="text-2xl font-extrabold tabular-nums">{formatMoney(refTotal)}</p></div>
        </div>
        <div className="mt-3">{code ? <AppShare link={referralLink(code)} code={code} /> : <p className="text-sm text-danger">No tienes código todavía. Escríbenos desde Ayuda.</p>}</div>
        {referred.length > 0 && (
          <>
            <h2 className="vz-app-h2 mb-3 mt-7">Tus invitados</h2>
            <ul className="vz-app-list">
              {referred.map((r) => (
                <li key={r.user_id} className="vz-app-row">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{r.display_name || "Creador"}</span>
                    <span className="block text-xs font-normal text-muted">{r.gone ? "Dado de baja" : (statusText[r.review_status] ?? r.review_status)} · {pct((rank.get(r.user_id) ?? 0) > commissions.referral_creator_first_n ? commissions.referral_creator_top_pct : commissions.referral_creator_pct)}</span>
                  </span>
                  <span className="font-extrabold tabular-nums">{formatMoney(bySource.get(r.user_id) ?? 0)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="mt-4 px-1 text-center text-xs text-muted">Tu comisión la paga Ritmya: tu invitado cobra lo mismo que si hubiera entrado solo.</p>
      </>
    );
  }

  return (
    <>
      {/* Referidos del 12/11/2026 (docs/referidos.md): por invitado y por campañas, no por tiempo. */}
      <Banner icon="referrals" title="Invita y" highlight="gana" subtitle={`Trae a otros creadores: ${pct(commissions.referral_creator_pct)} de lo que cobren tus ${commissions.referral_creator_first_n} primeros invitados en ${campaigns(commissions.referral_creator_campaigns)} y, del ${commissions.referral_creator_first_n + 1}.º en adelante, ${pct(commissions.referral_creator_top_pct)} de lo que cobren${commissions.referral_creator_top_campaigns > 0 ? ` en ${campaigns(commissions.referral_creator_top_campaigns)}` : ""}.`} />

      {/* Tarjeta «Recomienda y gana» (captura de Joan del 12/11/2026): qué gana y cuánto le falta para el siguiente tramo. */}
      {(() => {
        // Como el puesto de cada invitado y la comisión (SQL): cuentan también los que se dieron de baja.
        const n = referred.length;
        const goal = commissions.referral_creator_first_n + 1;
        const done = n >= goal;
        return (
          <div className="mb-6 rounded-2xl border border-brand/30 bg-gradient-to-br from-brand/15 to-transparent p-5">
            <p className="text-xl font-semibold text-foreground">Recomienda y gana €€</p>
            <p className="mt-1 text-sm text-foreground/80">
              Gana un {pct(commissions.referral_creator_pct)} de lo que gane cada creador que invites en {campaigns(commissions.referral_creator_campaigns)}
              {done ? `, y ya estás en el ${pct(commissions.referral_creator_top_pct)} con tus nuevos invitados.` : `. Desde tu ${goal}.º invitado, el ${pct(commissions.referral_creator_top_pct)}.`}
            </p>
            {!done && (
              <div className="mt-4">
                <div className="flex items-center justify-between text-xs text-muted">
                  <span>{n} de {goal} invitados</span>
                  <span>{goal - n === 1 ? "¡Te falta 1 para subir al " : `Te faltan ${goal - n} para subir al `}{pct(commissions.referral_creator_top_pct)}!</span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-foreground/[0.07]" aria-hidden="true">
                  <div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, (n / goal) * 100)}%` }} />
                </div>
              </div>
            )}
            <a href="#invitar" className="btn-primary mt-4 inline-flex min-h-11 items-center">Invitar creadores</a>
          </div>
        );
      })()}

      <div className="grid gap-3 sm:grid-cols-3">
        <Tile icon="referrals" label="Creadores invitados" value={active.length} hint={`${active.filter((r) => r.review_status === "approved").length} aprobados`} />
        <Tile icon="money" label="Ganado con referidos" value={formatMoney(refTotal)} hint="Lo paga Ritmya, no tu invitado" tone="ok" />
        <Tile icon="sparkles" label={referred.length >= commissions.referral_creator_first_n ? "Tus próximos invitados" : "Por cada invitado"} value={pct(referred.length >= commissions.referral_creator_first_n ? commissions.referral_creator_top_pct : commissions.referral_creator_pct)} hint={referred.length >= commissions.referral_creator_first_n ? `Ya tienes ${commissions.referral_creator_first_n}: desde el ${commissions.referral_creator_first_n + 1}.º, ${pct(commissions.referral_creator_top_pct)}` : `En ${campaigns(commissions.referral_creator_campaigns)} · desde el ${commissions.referral_creator_first_n + 1}.º invitado, ${pct(commissions.referral_creator_top_pct)}`} tone="brand" />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <Panel>
            <span id="invitar" className="block scroll-mt-24" aria-hidden="true" />
            <SectionTitle icon="link">Tu enlace de invitación</SectionTitle>
            <p className="mb-4 text-sm text-muted">Compártelo en tu bio, en tus stories o por WhatsApp. Quien se registre con él queda vinculado a ti.</p>
            {code ? <ShareLink link={referralLink(code)} code={code} /> : <p className="text-sm text-danger">No tienes código todavía. Escríbenos.</p>}
          </Panel>

          <Panel>
            <SectionTitle icon="referrals">Tus invitados</SectionTitle>
            {referred.length ? (
              <ul className="divide-y divide-border text-sm">
                {referred.map((r) => (
                  <li key={r.user_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                    <div className="min-w-0 flex-1 basis-40">
                      <p className="font-medium">{r.display_name || "Creador"}</p>
                      <p className="text-xs text-subtle">Invitado n.º {rank.get(r.user_id)} · {pct((rank.get(r.user_id) ?? 0) > commissions.referral_creator_first_n ? commissions.referral_creator_top_pct : commissions.referral_creator_pct)} · se unió el {r.referred_at ? formatDateEs(r.referred_at) : "—"}</p>
                    </div>
                    {r.gone ? <span className="inline-flex items-center rounded-full bg-foreground/[0.07] px-2.5 py-1 text-xs font-semibold text-foreground/80">Dado de baja</span> : <StatusPill status={r.review_status} />}
                    <span className="shrink-0 whitespace-nowrap text-right font-semibold">{formatMoney(bySource.get(r.user_id) ?? 0)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon="referrals" title="Todavía no has invitado a nadie" text="Cada creador que traigas y haga campañas te genera ingresos sin hacer nada más." />
            )}
          </Panel>
        </div>

        <div className="space-y-6">
          <Notice tone="info" title="Nunca sale del bolsillo de tu invitado">Tu comisión la paga Ritmya de su margen. Tu invitado cobra exactamente lo mismo que si hubiera entrado solo.</Notice>
        </div>
      </div>
    </>
  );
}
