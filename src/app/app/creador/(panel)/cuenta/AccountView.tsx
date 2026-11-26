import { redirect } from "next/navigation";
import { Banner, Notice, PageTitle, Panel, SectionTitle, StatusPill } from "@/components/app/creator/ui";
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
import Link from "next/link";
import { AppAccountHeader } from "./AppAccountHeader";
import { Icon } from "@/components/app/icons";
import { statusText } from "@/components/app/creator/ui";
import { signOut } from "@/app/(auth)/actions";
import { stopViewAs } from "@/lib/view-as";
import type { FiscalInput } from "@/lib/creator/validation";

/**
 * Cuenta del creador. En la web, todo en una página. En la app (especificación de RITMYA, Cuenta y Editar perfil):
 * `app-menu` es la pantalla Cuenta (perfil, cifras, lo que cobra, filas y la tarjeta de invitar) y `app-profile` es
 * Editar perfil (datos, perfil de creador, email y contraseña, avisos y borrar la cuenta).
 */
export async function CreatorAccountView({ searchParams, mode }: { searchParams: Promise<{ email?: string }>; mode: "web" | "app-menu" | "app-profile" }) {
  const s = await requireRole("creator");
  const inApp = mode !== "web";
  const [bundle, params, supabase, sp, com] = await Promise.all([getMyCreator(s.userId), getPricingParams(), createClient(), searchParams, getCommissions()]);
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
  const reviewKey = rejectedFinal ? "rejected_final" : creator.review_status;

  // Web (rediseño del 26/11/2026, «web creador.pdf»): submenú a la izquierda y una columna de tarjetas. Mismos
  // formularios y acciones que antes, cada uno con su botón de guardar; los datos de cobro siguen en Mi cartera.
  if (mode === "web") {
    const tone = reviewKey === "approved" ? "ok" : reviewKey === "pending" || reviewKey === "incomplete" ? "review" : "danger";
    const sections: { id: string; label: string; href?: string }[] = [
      { id: "perfil", label: "Perfil" },
      { id: "tiktok", label: "TikTok y precios" },
      { id: "contenido", label: "Tu contenido" },
      { id: "cobro", label: "Datos de cobro", href: "/app/creador/dinero#datos" },
      { id: "avisos", label: "Avisos" },
      { id: "acceso", label: "Acceso" },
      { id: "legal", label: "Legal" },
    ];
    // Como getPayoutState: con NIF e IBAN, listos para cobrar.
    const fiscal = (creator.fiscal ?? null) as Partial<FiscalInput> | null;
    const fiscalReady = !!fiscal?.tax_id && !!fiscal?.iban;
    const card = "vz-app-card scroll-mt-6 px-5 py-5 md:px-6";
    return (
      <>
        <PageTitle title="Cuenta" subtitle="Tus datos, tu perfil de creador y tu acceso." />
        <div className="md:grid md:grid-cols-[150px_minmax(0,1fr)] md:items-start md:gap-6 lg:grid-cols-[170px_minmax(0,760px)]">
          <nav aria-label="Apartados de Cuenta" className="mb-4 hidden md:sticky md:top-6 md:mb-0 md:block">
            <ul className="space-y-0.5 text-[13px] font-semibold">
              {sections.map((x) => (
                <li key={x.id}>
                  <a href={x.href ?? `#${x.id}`} className="block rounded-lg px-3 py-2 text-foreground/80 transition hover:bg-[var(--segment)] hover:text-foreground">{x.label}</a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="space-y-4">
            {creator.review_status === "suspended" && <Notice tone="danger" title="Tu perfil está suspendido">{creator.review_note ? `${creator.review_note} ` : ""}No puedes cambiar tu perfil ni participar en campañas. Si crees que es un error, escríbenos desde Ayuda.</Notice>}
            {creator.review_status === "rejected" && !rejectedFinal && <Notice tone="danger" title="Nos faltan cambios para aprobarte">{creator.review_note || "Revisa tu perfil y vuelve a enviarlo."}</Notice>}
            {rejectedFinal && <Notice tone="danger" title="No hemos podido aprobar tu perfil">{creator.review_note ? `Motivo: ${creator.review_note} ` : ""}No puedes cambiar ni reenviar tu perfil. Si crees que es un error, escríbenos desde Ayuda o a hola@ritmya.com.</Notice>}

            <section id="perfil" className={card} aria-labelledby="perfil-titulo">
              <h2 id="perfil-titulo" className="mb-4 text-lg font-extrabold">Perfil</h2>
              <BasicsForm userId={s.userId} initial={{ display_name: creator.display_name ?? s.profile.full_name ?? "", country: s.profile.country ?? "ES", avatar_url: creator.avatar_url, city: creator.city ?? "", birth_date: creator.birth_date ?? "", gender: creator.gender ?? "" }} disabled={creator.review_status === "suspended" || rejectedFinal} />
            </section>

            <section id="tiktok" className={card} aria-label="TikTok y precios">
              <AppAccountHeader titleTag="h2" name={creator.display_name || s.profile.full_name || "Creador"} avatar={creator.avatar_url} account={primaryAccount(accounts) ?? null} status={{ label: statusText[reviewKey] ?? reviewKey, tone }} />
              <p className="mt-4 text-sm"><Link href="/app/creador/cuentas-vinculadas" className="font-semibold text-brand-ink underline-offset-4 hover:underline">Gestionar mis cuentas vinculadas</Link></p>
            </section>

            <section id="contenido" className={card} aria-labelledby="contenido-titulo">
              <h2 id="contenido-titulo" className="mb-4 text-lg font-extrabold">Tu contenido</h2>
              <ProfileForm
                initial={{ niches: creator.niches, favorite_artists: creator.favorite_artists ?? [], content_language: creator.content_language ?? "es", audience_country: creator.audience_country ?? "ES" }}
                params={params}
                accounts={accounts.map((a) => ({ platform: a.platform, median_views_30d: a.median_views_30d, verified: a.verified, link_status: a.link_status }))}
                priceCents={creator.price_cents}
                overrideCents={creator.suggested_override_cents}
                reviewStatus={rejectedFinal ? "rejected_final" : creator.review_status}
              />
            </section>

            <Link id="cobro" href="/app/creador/dinero#datos" className="vz-app-row vz-app-card scroll-mt-6 !px-5 md:!px-6">
              <span className="flex-1">
                <span className="block text-lg font-extrabold">Datos de cobro</span>
                <span className="block text-sm font-normal text-muted">Tu IBAN y los datos de tu factura, en Mi cartera.</span>
              </span>
              {fiscalReady ? <span className="text-sm font-semibold text-ok">Listos</span> : <span className="text-sm font-semibold text-brand-ink">Faltan</span>}
              <Icon name="chevron" size={16} className="-rotate-90 text-muted" />
            </Link>

            <section id="avisos" className={card} aria-labelledby="avisos-titulo">
              <div className="mb-3 flex items-baseline justify-between gap-3">
                <h2 id="avisos-titulo" className="text-lg font-extrabold">Avisos y penalizaciones</h2>
                <span className="text-sm font-semibold tabular-nums text-muted">{recent.length}/3 en {STRIKE_WINDOW_DAYS} días</span>
              </div>
              {strikes?.length ? (
                <ul className="divide-y divide-border text-sm">
                  {strikes.map((st) => (
                    <li key={st.id} className="flex items-start gap-3 py-2.5">
                      <span className={`vz-app-tag ${st.kind === "penalty" ? "vz-app-tag-danger" : "vz-app-tag-review"} mt-0.5`}>{st.kind === "penalty" ? `Penalización ${st.amount_cents != null ? formatMoney(st.amount_cents) : ""}` : "Aviso"}</span>
                      <div className="min-w-0 flex-1">
                        <p>{st.reason}</p>
                        <p className="text-xs text-muted">{formatDateEs(st.created_at)} · {st.issued_by_role === "org" ? "del artista" : "de Ritmya"}{recent.includes(st) ? "" : ` · ya no cuenta (más de ${STRIKE_WINDOW_DAYS} días)`}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">Ninguno. Cumple los plazos y el brief de cada campaña y seguirá así. Con 3 avisos en 90 días revisamos la cuenta y podemos suspenderla.</p>
              )}
            </section>

            <section id="acceso" className={card} aria-labelledby="acceso-titulo">
              <h2 id="acceso-titulo" className="mb-4 text-lg font-extrabold">Acceso</h2>
              <AccessForms email={access.email} provider={provider} hasPassword={hasPassword} emailStatus={emailStatus} />
            </section>

            <section id="legal" className={card} aria-labelledby="legal-titulo">
              <h2 id="legal-titulo" className="mb-2 text-lg font-extrabold">Legal y sesión</h2>
              <ul className="mb-4 text-[15px]">
                <li><Link href="/legal#terminos" className="flex min-h-11 items-center gap-1.5 font-semibold">Términos y condiciones <Icon name="external" size={14} className="text-muted" /></Link></li>
                <li><Link href="/legal#privacidad" className="flex min-h-11 items-center gap-1.5 font-semibold">Política de privacidad <Icon name="external" size={14} className="text-muted" /></Link></li>
              </ul>
              <DangerZone hasPassword={hasPassword} balance={balance > 0 ? { cents: balance, label: formatMoney(balance), available: formatMoney(dm.availableCents), pending: formatMoney(dm.pendingCents) } : null} confirmCents={dm.confirmCents} awaiting={dm.awaitingCents ? formatMoney(dm.awaitingCents) : null} lostBonus={dm.lostBonusCents ? formatMoney(dm.lostBonusCents) : null} viewing={!!s.viewingAs} openPayout={openPayout} />
            </section>
          </div>
        </div>
      </>
    );
  }

  if (mode === "app-menu") {
    const tone = reviewKey === "approved" ? "ok" : reviewKey === "pending" || reviewKey === "incomplete" ? "review" : "danger";
    // Filas con título y subtítulo, sin iconos (especificación «creador app.pdf», Cuenta).
    const rows: { href: string; label: string; sub: string; aside?: string }[] = [
      { href: "/app/creador/estadisticas", label: "Estadísticas", sub: "Lo ganado y tu audiencia" },
      { href: "/app/creador/cuenta/perfil", label: "Editar perfil", sub: "Datos, sonidos, artistas y audiencia" },
      { href: "/app/creador/cuenta/perfil#avisos", label: "Avisos y penalizaciones", sub: "Con 3 en 90 días revisamos la cuenta", aside: `${recent.length}/3` },
      { href: "/app/creador/cuenta/perfil#acceso", label: "Acceso", sub: "Email y contraseña" },
    ];
    const list = (items: { href: string; label: string; sub?: string; aside?: string }[]) => (
      <ul className="vz-app-list">
        {items.map((r) => (
          <li key={r.label}>
            <Link href={r.href} className="vz-app-row">
              <span className="min-w-0 flex-1">
                <span className="block">{r.label}</span>
                {r.sub && <span className="block text-[13px] font-normal text-muted">{r.sub}</span>}
              </span>
              {r.aside && <span className="text-[15px] font-extrabold tabular-nums text-foreground">{r.aside}</span>}
              <Icon name="chevron" size={16} className="-rotate-90 text-muted" />
            </Link>
          </li>
        ))}
      </ul>
    );
    return (
      <div className="space-y-6">
        <AppAccountHeader name={creator.display_name || s.profile.full_name || "Creador"} avatar={creator.avatar_url} account={primaryAccount(accounts) ?? null} status={{ label: statusText[reviewKey] ?? reviewKey, tone }} />
        {list(rows)}
        <Link href="/app/creador/referidos" className="vz-app-dark flex items-center gap-4 px-4 py-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand text-[#160804]"><Icon name="gift" size={22} /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[17px] font-extrabold leading-snug">Invita a tus amigos y gana dinero</span>
            <span className="block text-sm opacity-75">Hasta un {com.referral_creator_top_pct.toLocaleString("es-ES")} % de lo que cobren</span>
          </span>
          <Icon name="chevron" size={18} className="-rotate-90 opacity-80" />
        </Link>
        {list([{ href: "/app/creador/ayuda", label: "Ayuda e incidencias" }])}
        {list([
          { href: "/legal#terminos", label: "Términos y condiciones" },
          { href: "/legal#privacidad", label: "Política de privacidad" },
        ])}
        <form action={s.viewingAs ? stopViewAs : signOut}>
          <button className="vz-app-btn-ghost w-full !text-danger">{s.viewingAs ? "Volver al admin" : "Cerrar sesión"}</button>
        </form>
      </div>
    );
  }

  return (
    <>
      {inApp ? (
        <div className="mb-5 flex items-center justify-between gap-3"><h1 className="vz-app-h1">Editar perfil</h1><StatusPill status={reviewKey} /></div>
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
          <div id="acceso" className="scroll-mt-20" />
          <SectionTitle icon="shield">{inApp ? "Email y contraseña" : "Acceso"}</SectionTitle>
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
          <div id="avisos" className="scroll-mt-20" />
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
