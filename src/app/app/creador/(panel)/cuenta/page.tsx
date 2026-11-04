import { redirect } from "next/navigation";
import { Banner, Notice, Panel, SectionTitle, StatusPill } from "@/components/app/creator/ui";
import { getAccountAuth, requireRole } from "@/lib/auth";
import { getPricingParams } from "@/lib/config";
import { getMyCreator } from "@/lib/creators";
import { createClient } from "@/lib/supabase/server";
import { AccessForms, BasicsForm, DangerZone, ProfileForm } from "./AccountForms";
import { formatMoney } from "@/lib/pricing";
import { formatDateEs } from "@/lib/dates";

export const metadata = { title: "Mi cuenta" };

export default async function CreatorAccount({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const s = await requireRole("creator");
  const [bundle, params, supabase, sp] = await Promise.all([getMyCreator(s.userId), getPricingParams(), createClient(), searchParams]);
  if (!bundle) redirect("/app/creador/onboarding");
  const { creator, accounts } = bundle;
  // Datos de acceso de la cuenta mostrada (en modo vista, los del creador observado, no los del admin).
  const [{ data: strikes }, access, { data: money }] = await Promise.all([
    supabase.from("creator_strikes").select("*").eq("creator_id", s.userId).order("created_at", { ascending: false }),
    getAccountAuth(s),
    supabase.rpc("creator_money_summary", { p_creator: s.userId }),
  ]);
  const { provider, hasPassword } = access;
  const m = (money ?? {}) as { available_cents?: number; pending_cents?: number };
  // Saldo sin cobrar (disponible + pendiente): con él no se puede borrar la cuenta (#310).
  const balance = Math.max(0, m.available_cents ?? 0) + Math.max(0, m.pending_cents ?? 0);
  const emailStatus = sp.email === "confirmado" || sp.email === "pendiente" ? sp.email : undefined;

  return (
    <>
      <Banner icon="user" title="Mi" highlight="cuenta" subtitle="Tus datos, tu perfil de creador y tu acceso." action={<StatusPill status={creator.review_status} />} />

      {creator.review_status === "suspended" && (
        <div className="mb-6">
          <Notice tone="danger" title="Tu perfil está suspendido">{creator.review_note ? `${creator.review_note} ` : ""}No puedes cambiar tu perfil ni participar en campañas. Si crees que es un error, escríbenos desde Ayuda.</Notice>
        </div>
      )}
      {creator.review_status === "rejected" && (
        <div className="mb-6">
          <Notice tone="danger" title="Nos faltan cambios para aprobarte">{creator.review_note || "Revisa tu perfil y vuelve a enviarlo."}</Notice>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel>
          <SectionTitle icon="user">Tus datos</SectionTitle>
          <BasicsForm userId={s.userId} initial={{ display_name: creator.display_name ?? s.profile.full_name ?? "", country: s.profile.country ?? "ES", avatar_url: creator.avatar_url }} disabled={creator.review_status === "suspended"} />
        </Panel>
        <Panel>
          <SectionTitle icon="shield">Acceso</SectionTitle>
          <AccessForms email={access.email} provider={provider} hasPassword={hasPassword} emailStatus={emailStatus} />
        </Panel>
        <Panel className="lg:col-span-2">
          <SectionTitle icon="sparkles">Perfil de creador y precio</SectionTitle>
          <ProfileForm
            initial={{ niches: creator.niches, content_language: creator.content_language ?? "es", audience_country: creator.audience_country ?? "ES" }}
            params={params}
            accounts={accounts.map((a) => ({ platform: a.platform, median_views_30d: a.median_views_30d, verified: a.verified, link_status: a.link_status }))}
            priceCents={creator.price_cents}
            reviewStatus={creator.review_status}
          />
        </Panel>
        <Panel className="lg:col-span-2">
          <div id="avisos" />
          <SectionTitle icon="shield" aside={`${strikes?.length ?? 0} / 3`}>Avisos y penalizaciones</SectionTitle>
          {strikes?.length ? (
            <ul className="divide-y divide-white/10 text-sm">
              {strikes.map((st) => (
                <li key={st.id} className="flex items-start gap-3 py-2.5">
                  <span className={`mt-0.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.kind === "penalty" ? "bg-danger/15 text-danger" : "bg-warn/15 text-warn"}`}>{st.kind === "penalty" ? `Penalización ${st.amount_cents != null ? (st.amount_cents / 100).toFixed(2) + " €" : ""}` : "Aviso"}</span>
                  <div className="min-w-0 flex-1">
                    <p>{st.reason}</p>
                    <p className="text-xs text-dim">{formatDateEs(st.created_at)} · {st.issued_by_role === "org" ? "del artista" : "de Viralizamos"}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-subtle">Ninguno. Cumple los plazos y el brief de cada campaña y seguirá así. Con 3 avisos revisamos la cuenta y podemos suspenderla.</p>
          )}
        </Panel>
        <Panel className="lg:col-span-2">
          <SectionTitle icon="alert">Sesión y cuenta</SectionTitle>
          <DangerZone hasPassword={hasPassword} balanceLabel={balance > 0 ? formatMoney(balance) : null} viewing={!!s.viewingAs} />
        </Panel>
      </div>
    </>
  );
}
