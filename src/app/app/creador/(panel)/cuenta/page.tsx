import { redirect } from "next/navigation";
import { Banner, Notice, Panel, SectionTitle, StatusPill } from "@/components/app/creator/ui";
import { getAccountAuth, requireRole } from "@/lib/auth";
import { getCommissions, getPricingParams } from "@/lib/config";
import { getMyCreator, primaryAccount } from "@/lib/creators";
import { createClient } from "@/lib/supabase/server";
import { AccessForms, BasicsForm, DangerZone, ProfileForm } from "./AccountForms";
import { formatMoney } from "@/lib/pricing";
import { deletionMoney } from "@/lib/bonus";
import { formatDateEs } from "@/lib/dates";
import { isRejectedFinal } from "@/lib/creator/server";
import { recentStrikes, STRIKE_WINDOW_DAYS } from "@/lib/creator/rules";
import { isAppRequest } from "@/lib/in-app";
import { AppAccountHeader } from "./AppAccountHeader";

export const metadata = { title: "Mi cuenta" };

export default async function CreatorAccount({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const s = await requireRole("creator");
  const [bundle, params, supabase, sp, inApp, com] = await Promise.all([getMyCreator(s.userId), getPricingParams(), createClient(), searchParams, isAppRequest(), getCommissions()]);
  if (!bundle) redirect("/app/creador/onboarding");
  const { creator, accounts } = bundle;
  // Datos de acceso de la cuenta mostrada (en modo vista, los del creador observado, no los del admin).
  const [{ data: strikes }, access, { data: money, error: moneyError }] = await Promise.all([
    supabase.from("creator_strikes").select("*").eq("creator_id", s.userId).order("created_at", { ascending: false }),
    getAccountAuth(s),
    supabase.rpc("creator_money_summary", { p_creator: s.userId }),
  ]);
  const { provider, hasPassword } = access;
  // Sin el saldo no se puede ofrecer la baja con su confirmación: lanza (error.tsx) en vez de tratarlo como 0 €.
  if (moneyError) throw new Error("No se ha podido leer tu saldo.");
  // Saldo sin cobrar (disponible + pendiente, sin los bonus que se anulan con la baja): para borrar la cuenta con él
  // hay que confirmarlo (#310, D1-2). Lo mismo que calcula la baja (removeCreatorAccount).
  const dm = deletionMoney((money ?? {}) as Parameters<typeof deletionMoney>[0]);
  const balance = dm.balanceCents;
  // Con un cobro en curso no se puede dar de baja (removeCreatorAccount lo para): se avisa desde el principio.
  const openPayout = Number((money as { open_payouts?: number } | null)?.open_payouts ?? 0) > 0;
  const rejectedFinal = isRejectedFinal(creator);
  // Solo cuentan para los 3 los de los últimos 90 días, como en issue_strike (D1-5).
  const recent = recentStrikes(strikes ?? []);
  const emailStatus = sp.email === "confirmado" || sp.email === "pendiente" ? sp.email : undefined;

  return (
    <>
      {inApp ? (
        // App de iOS (diseño del 19/11/2026): perfil, cifras, lo que cobra por vídeo e invitar; debajo, los datos y ajustes.
        <>
          <AppAccountHeader name={creator.display_name || s.profile.full_name || "Creador"} avatar={creator.avatar_url} account={primaryAccount(accounts) ?? null} referralPct={`${com.referral_creator_top_pct.toLocaleString("es-ES")} %`} />
          <div className="mb-3 mt-8 flex items-center justify-between gap-3"><h2 className="vz-app-h2">Datos y ajustes</h2><StatusPill status={rejectedFinal ? "rejected_final" : creator.review_status} /></div>
        </>
      ) : (
        <Banner icon="user" title="Mi" highlight="cuenta" subtitle="Tus datos, tu perfil de creador y tu acceso." action={<StatusPill status={rejectedFinal ? "rejected_final" : creator.review_status} />} />
      )}

      {creator.review_status === "suspended" && (
        <div className="mb-6">
          <Notice tone="danger" title="Tu perfil está suspendido">{creator.review_note ? `${creator.review_note} ` : ""}No puedes cambiar tu perfil ni participar en campañas. Si crees que es un error, escríbenos desde Ayuda.</Notice>
        </div>
      )}
      {creator.review_status === "rejected" && !rejectedFinal && (
        <div className="mb-6">
          <Notice tone="danger" title="Nos faltan cambios para aprobarte">{creator.review_note || "Revisa tu perfil y vuelve a enviarlo."}</Notice>
        </div>
      )}
      {rejectedFinal && (
        <div className="mb-6">
          <Notice tone="danger" title="No hemos podido aprobar tu perfil">{creator.review_note ? `Motivo: ${creator.review_note} ` : ""}No puedes cambiar ni reenviar tu perfil. Si crees que es un error, escríbenos desde Ayuda o a hola@ritmya.com.</Notice>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel>
          <div id="datos" />
          <SectionTitle icon="user">Tus datos</SectionTitle>
          <BasicsForm userId={s.userId} initial={{ display_name: creator.display_name ?? s.profile.full_name ?? "", country: s.profile.country ?? "ES", avatar_url: creator.avatar_url, city: creator.city ?? "", birth_date: creator.birth_date ?? "", gender: creator.gender ?? "" }} disabled={creator.review_status === "suspended" || rejectedFinal} />
        </Panel>
        <Panel>
          <SectionTitle icon="shield">Acceso</SectionTitle>
          <AccessForms email={access.email} provider={provider} hasPassword={hasPassword} emailStatus={emailStatus} />
        </Panel>
        <Panel className="lg:col-span-2">
          <SectionTitle icon="sparkles">Perfil de creador y precio</SectionTitle>
          <ProfileForm
            initial={{ niches: creator.niches, favorite_artists: creator.favorite_artists ?? [], content_language: creator.content_language ?? "es", audience_country: creator.audience_country ?? "ES" }}
            params={params}
            accounts={accounts.map((a) => ({ platform: a.platform, median_views_30d: a.median_views_30d, verified: a.verified, link_status: a.link_status }))}
            priceCents={creator.price_cents}
            overrideCents={creator.suggested_override_cents}
            reviewStatus={rejectedFinal ? "rejected_final" : creator.review_status}
          />
        </Panel>
        <Panel className="lg:col-span-2">
          <div id="avisos" />
          <SectionTitle icon="shield" aside={`${recent.length} / 3 en ${STRIKE_WINDOW_DAYS} días`}>Avisos y penalizaciones</SectionTitle>
          {strikes?.length ? (
            <ul className="divide-y divide-border text-sm">
              {strikes.map((st) => (
                <li key={st.id} className="flex items-start gap-3 py-2.5">
                  <span className={`mt-0.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.kind === "penalty" ? "bg-danger/15 text-danger" : "bg-warn/15 text-warn"}`}>{st.kind === "penalty" ? `Penalización ${st.amount_cents != null ? formatMoney(st.amount_cents) : ""}` : "Aviso"}</span>
                  <div className="min-w-0 flex-1">
                    <p>{st.reason}</p>
                    <p className="text-xs text-dim">{formatDateEs(st.created_at)} · {st.issued_by_role === "org" ? "del artista" : "de Ritmya"}{recent.includes(st) ? "" : ` · ya no cuenta (más de ${STRIKE_WINDOW_DAYS} días)`}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-subtle">Ninguno. Cumple los plazos y el brief de cada campaña y seguirá así. Con 3 avisos en 90 días revisamos la cuenta y podemos suspenderla.</p>
          )}
        </Panel>
        <Panel className="lg:col-span-2">
          <SectionTitle icon="alert">Sesión y cuenta</SectionTitle>
          <DangerZone hasPassword={hasPassword} balance={balance > 0 ? { cents: balance, label: formatMoney(balance), available: formatMoney(dm.availableCents), pending: formatMoney(dm.pendingCents) } : null} confirmCents={dm.confirmCents} awaiting={dm.awaitingCents ? formatMoney(dm.awaitingCents) : null} lostBonus={dm.lostBonusCents ? formatMoney(dm.lostBonusCents) : null} viewing={!!s.viewingAs} openPayout={openPayout} />
        </Panel>
      </div>
    </>
  );
}
