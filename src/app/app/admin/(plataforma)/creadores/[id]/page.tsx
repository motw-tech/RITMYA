import { artistLabel, nicheLabel } from "@/lib/niches";
import { scrapingEnabled } from "@/lib/scraping/apify";
import Link from "next/link";
import { BlocksCard } from "../../BlocksCard";
import { FiscalForm } from "@/app/app/creador/(panel)/dinero/FiscalForm";
import { saveCreatorFiscalAdmin } from "../actions";
import { isRevolutIban } from "@/lib/creator/fiscal";
import { ageFromBirthDate, genderLabel } from "@/lib/creator/demographics";
import { notFound } from "next/navigation";
import { Card, PageTitle } from "@/components/app/ui";
import { requireRole, VIEW_AS_PERMISSION } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { AUDIENCE_COUNTRIES, formatEur, formatMoney, formatNumber } from "@/lib/pricing";
import { primaryAccount } from "@/lib/creators";
import { tierRangesText } from "@/lib/campaign-formats";
import { must } from "@/lib/must";
import { fetchAll } from "@/lib/paginate";
import { getCommissions, getPricingVersion } from "@/lib/config";
import { approvalChecklist } from "@/lib/creator-review";
import { accountStatusLabel, adminEarningKindLabel, adminPayoutStatusText, linkStatusLabel, reviewStatusLabel, statsStatusLabel } from "@/lib/admin-labels";
import { AccessLinkButton } from "../../_shared/AccessLinkButton";
import { DeleteCreatorButton } from "../DeleteCreatorButton";
import { ViewAsButton } from "@/components/app/ViewAsButton";
import { CreatorAccountRow, CreatorAccountStatusForm, CreatorMacroForm, CreatorProfileForm, CreatorReviewForm, DeletedCreatorPayoutForm } from "./CreatorAdminForms";
import { AddEarningForm, EarningStatusButtons, LinkStatusButtons, PrivateFileLink } from "../../dinero/AdminMoneyForms";
import { heldReasonAdmin } from "@/lib/creator/video-money";
import { earningStatusText, payoutBreakdown } from "@/lib/money";
import type { CreatorMoneySummary } from "@/lib/database.types";
import { referralLink } from "@/lib/referrals";
import { StrikeAdmin } from "../../campanas/CampaignForms";
import { History } from "../../actividad/History";
import { formatDateEs, formatDateTimeEs } from "@/lib/dates";

const fmtDate = (iso: string | null) => (iso ? formatDateEs(iso) : null);

/** Ficha del creador. Si falla una lectura, la página de error del admin lo dice (sin enseñar trazas internas) (#171, #269). */
/** Nombre del enlace de invitación del equipo (sin comisión) con el que se registró. */
async function inviteLabel(code: string): Promise<string | null> {
  const { data } = await createAdminClient().from("invite_links").select("label").eq("code", code).maybeSingle();
  return data?.label ?? null;
}

export default async function AdminCreatorDetail({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireRole("admin");
  // Cada control según el permiso que exige su acción: sin él se ven los datos, no botones que luego fallan.
  const canManage = hasPermission(s.profile, "platform.manage");
  const canAdjust = hasPermission(s.profile, "money.adjust");
  const canDelete = hasPermission(s.profile, "creator.delete");
  const canLinks = hasPermission(s.profile, "access.links");
  const canPay = hasPermission(s.profile, "money.pay");
  // Cambiar el email tiene permiso propio (auditoría 01/12/2026): da acceso a la cuenta.
  const canEmail = hasPermission(s.profile, "account.email");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = createAdminClient();
  const [creatorRes, profileRes, accountsRes, historyRes, { data: userRes }, earningsRes, payoutsRes, statsRes, referredRes, strikesRes, privRes, moneyRes, videoMoneyRes, campaigns, pricingVersion, checklist] = await Promise.all([
    admin.from("creators").select("*").eq("user_id", id).maybeSingle(),
    admin.from("profiles").select("*").eq("id", id).maybeSingle(),
    admin.from("creator_accounts").select("*").eq("creator_id", id).order("created_at"),
    admin.from("creator_metrics_history").select("*, creator_accounts!inner(creator_id, platform, handle)").eq("creator_accounts.creator_id", id).order("measured_at", { ascending: false }).limit(20),
    admin.auth.admin.getUserById(id),
    admin.from("earnings").select("*", { count: "exact" }).eq("creator_id", id).order("created_at", { ascending: false }).limit(50),
    admin.from("payouts").select("*").eq("creator_id", id).order("requested_at", { ascending: false }).limit(50),
    admin.from("stats_uploads").select("*").eq("creator_id", id).order("created_at", { ascending: false }).limit(20),
    admin.from("creators").select("user_id, display_name, review_status, referred_at", { count: "exact" }).eq("referred_by", id).limit(100),
    admin.from("creator_strikes").select("*").eq("creator_id", id).order("created_at", { ascending: false }).limit(50),
    admin.from("creator_private").select("internal_note, internal_rating, min_override_note, min_override_at, min_override_by, below_minimum_at").eq("user_id", id).maybeSingle(),
    admin.rpc("creator_money_summary", { p_creator: id }),
    // Qué vídeos tienen el dinero retenido y por qué (29/12/2026).
    admin.rpc("creator_video_money", { p_creator: id }),
    // Todas las campañas del selector de bonus (solo id y nombre), sin el corte silencioso en 300.
    canAdjust ? fetchAll((a, b) => admin.from("campaigns").select("id, name").in("status", ["approved", "active", "paused", "finished"]).order("created_at", { ascending: false }).order("id").range(a, b)) : Promise.resolve([] as { id: string; name: string }[]),
    getPricingVersion(),
    approvalChecklist(id),
  ]);
  const creator = must(creatorRes, "creador");
  const profile = must(profileRes, "perfil");
  if (!creator || !profile) notFound();
  const accounts = must(accountsRes, "cuentas") ?? [];
  const history = must(historyRes, "mediciones") ?? [];
  const earnings = must(earningsRes, "movimientos") ?? [];
  const payouts = must(payoutsRes, "cobros") ?? [];
  const stats = must(statsRes, "estadísticas") ?? [];
  const referred = must(referredRes, "referidos") ?? [];
  const strikes = must(strikesRes, "avisos") ?? [];
  const priv = must(privRes, "notas internas");
  const heldOf = new Map((must(videoMoneyRes, "dinero por vídeo") ?? []).map((m) => [m.video_id, heldReasonAdmin(m.state)]));
  const money = must(moneyRes, "resumen de dinero") as unknown as CreatorMoneySummary | null;
  const referrerRes = creator.referred_by ? await admin.from("creators").select("user_id, display_name, fiscal").eq("user_id", creator.referred_by).maybeSingle() : null;
  const referrer: { user_id: string; display_name: string | null; fiscal: unknown } | null = referrerRes ? must(referrerRes, "padrino") : null;
  const fiscal = (creator.fiscal ?? null) as { fiscal_name?: string; tax_id?: string; address?: string; city?: string; postal_code?: string; country?: string; iban?: string; paypal_email?: string; kind?: string; is_company?: boolean; vat_registered?: boolean } | null;
  const email = userRes?.user?.email ?? "";
  const provider = userRes?.user?.app_metadata?.provider ?? "email";
  // Cuenta dada de baja (anonimizada): la misma marca que lee creator_deleted en la base de datos.
  const deleted = userRes?.user?.app_metadata?.deleted === true || /^baja-.+@usuarios\.viralizamos\.invalid$/.test(email);
  const openPayout = payouts.some((p) => p.status === "requested" || p.status === "invoice_received");
  // Mismo IBAN o NIF que su padrino: create_referral_commission no le genera comisión (autorreferido).
  const norm = (x?: string | null) => (x ?? "").replace(/[\s.-]/g, "").toUpperCase();
  const refFiscal = (referrer?.fiscal ?? null) as { iban?: string; tax_id?: string } | null;
  const sameAsReferrer = !!refFiscal && ((!!norm(fiscal?.iban) && norm(fiscal?.iban) === norm(refFiscal.iban)) || (!!norm(fiscal?.tax_id) && norm(fiscal?.tax_id) === norm(refFiscal.tax_id)));
  const audienceLabel = AUDIENCE_COUNTRIES.find(([c]) => c === creator.audience_country)?.[1] ?? creator.audience_country;
  // Misma cuenta principal que en la lista de creadores (#268).
  const main = primaryAccount(accounts);
  const outdated = !!pricingVersion && (!creator.suggested_pricing_at || creator.suggested_pricing_at < pricingVersion);
  const pricingLabel = creator.suggested_pricing_at ? `con los parámetros del ${formatDateTimeEs(creator.suggested_pricing_at)}${outdated ? ", ya cambiados" : ""}` : "versión de parámetros desconocida";

  return (
    <>
      <PageTitle
        title={creator.display_name || "(sin nombre)"}
        back={{ href: "/app/admin/creadores", label: "Creadores" }}
        meta={[
          { label: "Email", value: email },
          { label: "Entra con", value: provider },
          { label: "Alta", value: fmtDate(creator.created_at) },
          ...(creator.invited_via ? [{ label: "Llegó por", value: `Enlace de ${(await inviteLabel(creator.invited_via)) ?? creator.invited_via}` }] : []),
          { label: "Asistente", value: `paso ${Math.min(creator.onboarding_step, 5)}/5` },
          ...(creator.niches.length ? [{ label: "Sonidos", value: creator.niches.map(nicheLabel).join(", ") }] : []),
          ...(creator.favorite_artists?.length ? [{ label: "Artistas", value: creator.favorite_artists.map(artistLabel).join(", ") }] : []),
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className="badge bg-border">{creator.review_status === "rejected" && !creator.rejected_final ? "Cambios pedidos" : reviewStatusLabel[creator.review_status]}</span>
            {deleted && <span className="badge bg-danger/15 text-danger">Cuenta dada de baja</span>}
            {!deleted && hasPermission(s.profile, VIEW_AS_PERMISSION) && <ViewAsButton userId={id} label="Ver como él" className="btn-secondary text-xs" />}
            {/* Enlace de acceso de un solo uso para este creador. */}
            {!deleted && canLinks && <AccessLinkButton email={email} name={creator.display_name || ""} />}
            {!deleted && canLinks && <AccessLinkButton email={email} name={creator.display_name || ""} kind="password" />}
            {!deleted && canDelete && <DeleteCreatorButton id={id} name={creator.display_name || email} redirectTo="/app/admin/creadores" />}
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          // Ciudad, edad y género (13/11/2026): los antiguos pueden no tenerlos.
          ["Perfil", creator.city || "Sin ciudad", [ageFromBirthDate(creator.birth_date) != null ? `${ageFromBirthDate(creator.birth_date)} años` : "sin edad", genderLabel(creator.gender) ?? "sin género"].join(" · ")],
          ["Mediana de views", formatNumber(main?.median_views_30d ?? null), main ? `${main.platform} @${main.handle}` : "sin cuenta principal"],
          ["Audiencia", `${audienceLabel} (× ${Number(creator.audience_factor ?? 1).toLocaleString("es-ES")})`, undefined],
          // Lo que cobra de verdad (Joan, 18/12/2026): el rango por formato de la tabla de tramos, no el «sugerido» antiguo
          // (1 € por 1.000 views; con 244.000 views decía 244 €). El sugerido y el precio de partida siguen en la ficha.
          ["Cobra por vídeo", tierRangesText(main?.median_views_30d) ?? "Sin views medidas", `precio de partida del perfil ${formatEur(creator.price_cents)}${creator.suggested_override_cents != null ? " · fijado a mano por Ritmya" : outdated ? " · sugerido con parámetros antiguos" : ""}`],
        ].map(([l, v, hint]) => (
          <div key={l} className="card py-4">
            <p className="text-xs uppercase tracking-wide text-muted">{l}</p>
            {l === "Cobra por vídeo" ? <div className="mt-1 text-sm font-semibold">{String(v).split(" · ").map((x) => <p key={x}>{x}</p>)}</div> : <p className="mt-1 text-xl font-bold">{v}</p>}
            {hint && <p className="text-[11px] text-muted">{hint}</p>}
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <Card title={canManage && !deleted ? "Ficha (editable)" : "Ficha"}>
            {deleted ? <p className="mb-3 text-sm text-muted">Cuenta dada de baja: su ficha queda en solo lectura.</p> : !canManage && <p className="mb-3 text-sm text-muted">Solo puedes consultar: no tienes el permiso «Gestionar campañas, creadores y vinculaciones».</p>}
            <CreatorProfileForm
              creatorId={id}
              readOnly={!canManage || deleted}
              canEditEmail={canEmail}
              v={{
                display_name: creator.display_name ?? profile.full_name ?? "",
                email,
                country: profile.country ?? "ES",
                content_language: creator.content_language ?? "es",
                audience_country: creator.audience_country ?? "ES",
                birth_date: creator.birth_date ?? "",
                niches: creator.niches,
                // El campo manual solo se rellena si hay un valor manual (#166).
                suggested_override_eur: creator.suggested_override_cents != null ? creator.suggested_override_cents / 100 : null,
                suggested_computed_cents: creator.suggested_computed_cents,
                suggested_pricing_label: pricingLabel,
                price_eur: creator.price_cents != null ? creator.price_cents / 100 : null,
                internal_rating: priv?.internal_rating ?? null,
                internal_note: priv?.internal_note ?? "",
              }}
            />
          </Card>

          <Card title="Tipo de creador y precio fijo">
            <CreatorMacroForm
              creatorId={id}
              readOnly={!canManage || deleted}
              generalFeePct={(await getCommissions()).creator_fee_pct}
              v={{ macro: creator.macro, price_eur: creator.macro_price_cents != null ? creator.macro_price_cents / 100 : null, fee_pct: creator.macro_fee_pct != null ? Number(creator.macro_fee_pct) : null, content_creator: creator.content_creator, fixed_eur: creator.fixed_price_cents != null ? creator.fixed_price_cents / 100 : null, signup_code: creator.signup_code as "macro" | "music" | null, requested_eur: creator.requested_price_cents != null ? creator.requested_price_cents / 100 : null, admin_invited: creator.admin_invited }}
            />
          </Card>

          <Card title={canManage && !deleted ? "Cuentas y cifras (editables)" : "Cuentas y cifras"}>
            {accounts.length ? (
              <div className="divide-y divide-border">
                {accounts.map((a) => (
                  <div key={a.id}>
                    <CreatorAccountRow creatorId={id} account={a} scrapingEnabled={scrapingEnabled(a.platform)} readOnly={!canManage || deleted} />
                    <div className="flex flex-wrap items-center gap-2 pb-3 text-xs">
                      <span className={`badge ${a.link_status === "linked" ? "bg-ok/15 text-ok" : a.link_status === "rejected" ? "bg-danger/15 text-danger" : "bg-warn/15 text-warn"}`}>{linkStatusLabel[a.link_status]}</span>
                      {a.id === main?.id && <span className="badge bg-brand-soft text-brand">Principal</span>}
                      {a.link_code && a.link_status !== "linked" && <span className="text-muted">Código en bio: <code className="font-mono">{a.link_code}</code>{a.url ? <> · <a className="text-brand hover:underline" href={a.url} target="_blank" rel="noreferrer">comprobar perfil</a></> : null}</span>}
                      {canManage && !deleted && <LinkStatusButtons accountId={a.id} creatorId={id} status={a.link_status} handle={a.handle} />}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted">Sin cuentas todavía (el creador no ha pasado del paso 2 del asistente).</p>
            )}
          </Card>

          <Card title="Dinero: movimientos y cobros">
            <div className="mb-4 grid gap-2 text-xs sm:grid-cols-3 lg:grid-cols-5">
              {([["Generado", money?.generated_cents ?? 0, "bruto"], ["Disponible", money?.available_cents ?? 0, money?.reserved_cents ? `+ ${formatMoney(money.reserved_cents)} en cobro` : "sin pedir"], ["Retenido", money?.held_cents ?? 0, "no lo puede cobrar: motivo en cada movimiento"], ["Pendiente", money?.pending_cents ?? 0, "sin confirmar"], ["Pagado", money?.paid_net_cents ?? 0, `neto · ${formatMoney(money?.paid_gross_cents ?? 0)} bruto`]] as const).map(([l, v, hint]) => (
                <div key={l} className="rounded-lg border border-border px-3 py-2"><p className="text-muted">{l}</p><p className="text-base font-bold">{formatMoney(v)}</p><p className="text-[11px] text-muted">{hint}</p></div>
              ))}
            </div>
            {canAdjust && (
              <>
                <p className="label">Añadir premio o ajuste</p>
                <AddEarningForm creatorId={id} creatorName={creator.display_name || email} campaigns={campaigns} />
                {creator.referred_by && <p className="help">Tiene padrino: sus bonus de campaña le dan comisión de referido.</p>}
              </>
            )}
            {earnings.length ? (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[640px] text-xs">
                  <thead className="text-left text-muted"><tr><th className="py-1">Fecha</th><th>Tipo</th><th>Campaña / sound</th><th>Estado</th><th className="text-right">Importe</th><th></th></tr></thead>
                  <tbody className="divide-y divide-border">
                    {earnings.map((e) => (
                      <tr key={e.id}>
                        <td className="py-1.5">{fmtDate(e.created_at)}</td>
                        <td>{adminEarningKindLabel(e)}</td>
                        <td className="text-muted">{[e.campaign_name, e.sound].filter(Boolean).join(" · ") || e.description || "—"}</td>
                        <td>{earningStatusText(e)}{e.video_id && e.status === "available" && !e.payout_id && heldOf.get(e.video_id) ? <span className="block text-[11px] text-danger">{heldOf.get(e.video_id)}</span> : null}</td>
                        <td className="text-right font-medium">{formatMoney(e.amount_cents)}</td>
                        <td className="text-right">{canAdjust ? <EarningStatusButtons id={e.id} status={e.status} locked={!!e.payout_id} linkedToVideo={!!e.video_id} amountLabel={formatMoney(e.amount_cents)} /> : e.payout_id ? <span className="text-xs text-muted">en cobro</span> : null}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-3 text-sm text-muted">Sin movimientos todavía.</p>
            )}
            {canPay && (money?.available_cents ?? 0) > 0 && !openPayout && <DeletedCreatorPayoutForm creatorId={id} availableLabel={formatMoney(money?.available_cents ?? 0)} hasFiscal={!!fiscal?.tax_id && (!!fiscal?.iban || (!!deleted || profile.status === "suspended") && !!fiscal?.paypal_email)} paypal={!fiscal?.iban && !!fiscal?.paypal_email} deleted={deleted} accountState={deleted ? "deleted" : profile.status === "suspended" ? "suspended" : "active"} />}
            {(earningsRes.count ?? 0) > earnings.length && <Link href={`/app/admin/dinero/movimientos?creador=${id}`} className="btn-ghost mt-2 text-xs">Ver los {earningsRes.count} movimientos →</Link>}
            {payouts.length ? (
              <div className="mt-4 border-t border-border pt-3 text-xs">
                <p className="label">Cobros</p>
                <ul className="divide-y divide-border">
                  {payouts.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center gap-2 py-1.5">
                      <span className="font-medium">pagar {formatMoney(payoutBreakdown(p).net_cents)}</span>
                      {p.fee_cents ? <span className="text-muted">({payoutBreakdown(p).text})</span> : null}
                      <span className="badge bg-border">{adminPayoutStatusText(p)}</span>
                      <span className="text-muted">{fmtDate(p.requested_at)}</span>
                      {p.invoice_path && <PrivateFileLink path={p.invoice_path} label="Ver factura" />}
                      <Link href={`/app/admin/dinero?creador=${id}${p.status === "paid" || p.status === "rejected" ? `&estado=${p.status}` : ""}`} className="ml-auto text-brand hover:underline">Gestionar →</Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </Card>

          <Card title="Datos de cobro">
            {fiscal?.tax_id ? (
              <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
                <div><dt className="text-xs text-muted">{fiscal.is_company ? "Razón social" : "Nombre"}</dt><dd>{fiscal.fiscal_name}</dd></div>
                <div><dt className="text-xs text-muted">{fiscal.is_company ? "CIF" : "NIF"}</dt><dd>{fiscal.tax_id}</dd></div>
                <div className="sm:col-span-2"><dt className="text-xs text-muted">Dirección</dt><dd>{fiscal.address}, {fiscal.postal_code} {fiscal.city} ({fiscal.country})</dd></div>
                <div><dt className="text-xs text-muted">IBAN</dt><dd className="break-all font-mono">{fiscal.iban ? fiscal.iban : "— (falta: sin IBAN no puede pedir el cobro)"}{fiscal.iban ? <span className="ml-2 font-sans text-xs text-muted">{isRevolutIban(fiscal.iban) ? "Revolut · cobro gratis" : "Otro banco · con comisión de transferencia"}</span> : null}</dd></div>
                {fiscal.paypal_email && !fiscal.iban ? <div><dt className="text-xs text-muted">PayPal (sistema anterior)</dt><dd className="break-all">{fiscal.paypal_email}</dd></div> : null}
                <div><dt className="text-xs text-muted">IVA</dt><dd>{fiscal.vat_registered ? "Sus facturas llevan IVA" : "Sin IVA"}</dd></div>
              </dl>
            ) : (
              <p className="text-sm text-muted">Todavía no los ha rellenado.</p>
            )}
            {canPay && !deleted && (
              <details className="mt-3 rounded-lg border border-border p-3 [&[open]>summary]:mb-3">
                <summary className="cursor-pointer text-xs font-medium">{fiscal?.tax_id ? "Cambiar en su nombre" : "Rellenar en su nombre"}</summary>
                <FiscalForm initial={fiscal as never} hasPassword={false} openPayout={false} adminSave={saveCreatorFiscalAdmin.bind(null, id)} />
                <p className="help mt-2">Le avisamos por email. Un cobro sin pagar pasa al IBAN nuevo.</p>
              </details>
            )}
          </Card>

          <Card title="Estadísticas enviadas">
            {stats.length ? (
              <ul className="divide-y divide-border text-sm">
                {stats.map((u) => (
                  <li key={u.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span>{fmtDate(u.created_at)}</span>
                    <span className={`badge ${u.status === "reviewed" ? "bg-ok/15 text-ok" : u.status === "rejected" ? "bg-danger/15 text-danger" : "bg-warn/15 text-warn"}`}>{statsStatusLabel[u.status]}</span>
                    <PrivateFileLink path={u.video_path} label="▶ Ver grabación" />
                    {/* A esa grabación concreta, no a la lista general (#268). */}
                    <Link href={`/app/admin/estadisticas?estado=all&id=${u.id}`} className="ml-auto text-xs text-brand hover:underline">Revisar →</Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">No ha subido ninguna grabación.</p>
            )}
          </Card>

          <Card title="Historial de mediciones">
            {history.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-xs">
                  <thead className="text-left text-muted"><tr><th className="py-1">Fecha</th><th>Cuenta</th><th className="text-right">Seguidores</th><th className="text-right">Media</th><th className="text-right">Vídeos 30d</th><th className="text-right">Sugerido</th></tr></thead>
                  <tbody className="divide-y divide-border">
                    {history.map((h) => {
                      const acc = h.creator_accounts as unknown as { platform: string; handle: string };
                      return (
                        <tr key={h.id}>
                          <td className="py-1">{formatDateTimeEs(h.measured_at)}</td>
                          <td>{acc.platform} @{acc.handle}</td>
                          <td className="text-right">{formatNumber(h.followers)}</td>
                          <td className="text-right">{formatNumber(h.median_views_30d)}</td>
                          <td className="text-right">{h.videos_30d ?? "—"}</td>
                          <td className="text-right">{formatEur(h.suggested_price_cents)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-muted">Sin mediciones automáticas.</p>
            )}
          </Card>
          <BlocksCard creatorId={id} canManage={canManage} />
          <History creatorId={id} />
        </div>

        <div className="min-w-0 space-y-4">
          <Card title="Revisión">
            {(() => {
              // Mínimo para entrar (TikTok): visible también sin permiso de gestión. Los ya aprobados no se tocan.
              const min = checklist.find((c) => c.key === "minimum");
              if (!min) return null;
              return (
                <div className={`mb-4 rounded-lg border px-3 py-2 text-xs ${min.ok ? "border-ok/40 bg-ok/5" : "border-warn/40 bg-warn/5"}`}>
                  <p className={min.ok ? "text-ok" : "text-warn"}>
                    {min.ok ? "✓" : "✗"} {min.label}
                    {!min.ok && creator.review_status === "approved" && " (ya estaba aprobado: sigue igual)"}
                  </p>
                  {priv?.min_override_at && (
                    <p className="mt-1 text-muted">Aprobado sin el mínimo el {formatDateTimeEs(priv.min_override_at)}: «{priv.min_override_note}».</p>
                  )}
                  {/* AD5: se envió a revisión por debajo de los mínimos (lo decide el admin). */}
                  {priv?.below_minimum_at && <p className="mt-1 font-semibold text-warn">Se envió a revisión por debajo del mínimo el {formatDateTimeEs(priv.below_minimum_at)}.</p>}
                </div>
              );
            })()}
            {deleted ? <p className="text-sm text-muted">Cuenta dada de baja: ya no se revisa.</p> : canManage ? <CreatorReviewForm creatorId={id} status={creator.review_status} note={creator.review_note ?? ""} checklist={checklist} /> : <p className="text-sm text-muted">Solo puedes consultar: no tienes el permiso «Gestionar campañas, creadores y vinculaciones».</p>}
          </Card>
          <Card title={`Avisos y penalizaciones (${strikes.length})`}>
            {canManage && !deleted && <StrikeAdmin creatorId={id} canPenalize={canAdjust} />}
            {strikes.length ? (
              <ul className="mt-3 divide-y divide-border text-xs">
                {strikes.map((st) => (
                  <li key={st.id} className="py-1.5"><span className={`badge ${st.kind === "penalty" ? "bg-danger/15 text-danger" : "bg-warn/15 text-warn"}`}>{st.kind === "penalty" ? `−${formatMoney(Math.abs(st.amount_cents ?? 0))}` : "Aviso"}</span> {st.reason} <span className="text-muted">· {fmtDate(st.created_at)} · {st.issued_by_role === "org" ? "artista" : "admin"}</span></li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-muted">Ninguno.</p>
            )}
            {strikes.length >= 3 && <p className="mt-2 text-xs font-semibold text-danger">3 o más avisos: valora ocultarlo a los artistas desde Revisión.</p>}
          </Card>
          <Card title="Referidos">
            <p className="text-sm">Código: <code className="font-mono">{creator.referral_code ?? "—"}</code></p>
            {creator.referral_code && <p className="mt-1 break-all text-xs text-muted">{referralLink(creator.referral_code)}</p>}
            <p className="mt-2 text-sm">Invitado por: {referrer ? <Link href={`/app/admin/creadores/${referrer.user_id}`} className="text-brand hover:underline">{referrer.display_name || "creador"}</Link> : <span className="text-muted">nadie</span>}</p>
            {sameAsReferrer && <p className="mt-1 text-xs text-warn">Mismo IBAN o NIF que su padrino: no genera comisión de referido.</p>}
            <p className="mt-2 text-sm">Ha invitado a {referredRes.count ?? referred.length}{(referredRes.count ?? 0) > referred.length ? ` (se muestran ${referred.length})` : ""}:</p>
            {referred.length ? (
              <ul className="mt-1 space-y-1 text-xs">
                {referred.map((r) => (
                  <li key={r.user_id}><Link href={`/app/admin/creadores/${r.user_id}`} className="text-brand hover:underline">{r.display_name || "creador"}</Link> <span className="text-muted">· {reviewStatusLabel[r.review_status]}</span></li>
                ))}
              </ul>
            ) : null}
          </Card>
          <Card title="Acceso a la cuenta">
            <p className="text-sm text-muted">Estado: {accountStatusLabel[profile.status]}{profile.status === "suspended" && profile.suspended_reason ? ` (${profile.suspended_reason})` : ""}</p>
            {deleted ? <p className="mt-2 text-xs text-muted">Cuenta dada de baja: su acceso está cerrado y no se puede desbloquear.</p> : canDelete ? <CreatorAccountStatusForm creatorId={id} status={profile.status} /> : <p className="mt-2 text-xs text-muted">Solo puedes consultar: no tienes el permiso «Dar de baja creadores».</p>}
          </Card>
        </div>
      </div>
    </>
  );
}
