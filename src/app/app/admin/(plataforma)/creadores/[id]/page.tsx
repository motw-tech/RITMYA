import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, PageTitle, StatusBadge } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { AUDIENCE_COUNTRIES, formatEur, formatMoney, formatNumber } from "@/lib/pricing";
import { AccessLinkButton } from "../../_shared/AccessLinkButton";
import { DeleteCreatorButton } from "../DeleteCreatorButton";
import { ViewAsButton } from "@/components/app/ViewAsButton";
import { CreatorAccountRow, CreatorAccountStatusForm, CreatorProfileForm, CreatorReviewForm } from "./CreatorAdminForms";
import { AddEarningForm, EarningStatusButtons, LinkStatusButtons, PrivateFileLink } from "../../dinero/AdminMoneyForms";
import { earningKindLabel, earningStatusText, payoutBreakdown, payoutStatusLabel } from "@/lib/money";
import type { CreatorMoneySummary } from "@/lib/database.types";
import { referralLink } from "@/lib/referrals";
import { StrikeAdmin } from "../../campanas/CampaignForms";

/** Envuelve la ficha: si algo falla al cargar, el admin ve el error real en vez de una página en blanco. */
export default async function AdminCreatorDetail(props: { params: Promise<{ id: string }> }) {
  try {
    return await Detail(props);
  } catch (e) {
    const digest = (e as { digest?: string })?.digest ?? "";
    if (digest.startsWith("NEXT_")) throw e; // redirect() / notFound()
    const message = e instanceof Error ? `${e.name}: ${e.message}\n${e.stack ?? ""}` : String(e);
    return (
      <>
        <PageTitle title="No se ha podido cargar la ficha" intro="Copia este error y pásaselo a quien mantiene la plataforma." actions={<Link href="/app/admin/creadores" className="btn-ghost">← Volver</Link>} />
        <pre className="card overflow-x-auto whitespace-pre-wrap text-xs text-danger">{message}</pre>
      </>
    );
  }
}

async function Detail({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("admin");
  const { id } = await params;
  const admin = createAdminClient();
  const [{ data: creator }, { data: profile }, { data: accounts }, { data: history }, { data: userRes }, { data: earnings }, { data: payouts }, { data: stats }, { data: referred }, { data: strikes }, { data: priv }, { data: moneyRaw }, { data: campaigns }] = await Promise.all([
    admin.from("creators").select("*").eq("user_id", id).maybeSingle(),
    admin.from("profiles").select("*").eq("id", id).maybeSingle(),
    admin.from("creator_accounts").select("*").eq("creator_id", id).order("created_at"),
    admin.from("creator_metrics_history").select("*, creator_accounts!inner(creator_id, platform, handle)").eq("creator_accounts.creator_id", id).order("measured_at", { ascending: false }).limit(20),
    admin.auth.admin.getUserById(id),
    admin.from("earnings").select("*").eq("creator_id", id).order("created_at", { ascending: false }).limit(100),
    admin.from("payouts").select("*").eq("creator_id", id).order("requested_at", { ascending: false }),
    admin.from("stats_uploads").select("*").eq("creator_id", id).order("created_at", { ascending: false }),
    admin.from("creators").select("user_id, display_name, review_status, referred_at").eq("referred_by", id),
    admin.from("creator_strikes").select("*").eq("creator_id", id).order("created_at", { ascending: false }),
    admin.from("creator_private").select("internal_note, internal_rating").eq("user_id", id).maybeSingle(),
    admin.rpc("creator_money_summary", { p_creator: id }),
    admin.from("campaigns").select("id, name").in("status", ["approved", "active", "paused", "finished"]).order("created_at", { ascending: false }).limit(300),
  ]);
  if (!creator || !profile) notFound();
  const referrer = creator.referred_by ? (await admin.from("creators").select("user_id, display_name").eq("user_id", creator.referred_by).maybeSingle()).data : null;
  const fiscal = (creator.fiscal ?? null) as { fiscal_name?: string; tax_id?: string; address?: string; city?: string; postal_code?: string; country?: string; iban?: string; is_company?: boolean; vat_registered?: boolean } | null;
  // Totales de todos sus movimientos, calculados en SQL; "Disponible" = sin cobro asignado, igual que en Cobros (#52).
  const money = moneyRaw as unknown as CreatorMoneySummary | null;
  const email = userRes?.user?.email ?? "";
  const provider = userRes?.user?.app_metadata?.provider ?? "email";
  const scrapingEnabled = !!process.env.APIFY_TOKEN;
  const audienceLabel = AUDIENCE_COUNTRIES.find(([c]) => c === creator.audience_country)?.[1] ?? creator.audience_country;

  return (
    <>
      <PageTitle
        title={creator.display_name || "(sin nombre)"}
        intro={`${email} · entra con ${provider} · alta el ${new Date(creator.created_at).toLocaleDateString("es-ES")} · paso del asistente ${Math.min(creator.onboarding_step, 5)}/5`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={creator.review_status} />
            <ViewAsButton userId={id} label="Ver como él" className="btn-secondary text-xs" />
            <AccessLinkButton email={email} name={creator.display_name || ""} />
            <DeleteCreatorButton id={id} name={creator.display_name || email} redirectTo="/app/admin/creadores" />
            <Link href="/app/admin/creadores" className="btn-ghost">← Volver</Link>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-4">
        {[
          ["Views medias", formatNumber(accounts?.find((a) => a.median_views_30d)?.median_views_30d ?? null)],
          ["Audiencia", `${audienceLabel} (× ${Number(creator.audience_factor ?? 1).toLocaleString("es-ES")})`],
          ["Sugerido", formatEur(creator.suggested_price_cents)],
          ["Precio fijado", formatEur(creator.price_cents)],
        ].map(([l, v]) => (
          <div key={l} className="card py-4">
            <p className="text-xs uppercase tracking-wide text-muted">{l}</p>
            <p className="mt-1 text-xl font-bold">{v}</p>
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Ficha (editable)">
            <CreatorProfileForm
              creatorId={id}
              v={{
                display_name: creator.display_name ?? profile.full_name ?? "",
                email,
                country: profile.country ?? "ES",
                content_language: creator.content_language ?? "es",
                audience_country: creator.audience_country ?? "ES",
                niches: creator.niches,
                suggested_eur: creator.suggested_price_cents ? creator.suggested_price_cents / 100 : null,
                price_eur: creator.price_cents ? creator.price_cents / 100 : null,
                internal_rating: priv?.internal_rating ?? null,
                internal_note: priv?.internal_note ?? "",
              }}
            />
          </Card>

          <Card title="Cuentas y cifras (editables)">
            {accounts?.length ? (
              <div className="divide-y divide-border">
                {accounts.map((a) => (
                  <div key={a.id}>
                    <CreatorAccountRow creatorId={id} account={a} scrapingEnabled={scrapingEnabled} />
                    <div className="flex flex-wrap items-center gap-2 pb-3 text-xs">
                      <span className={`badge ${a.link_status === "linked" ? "bg-ok/15 text-ok" : a.link_status === "rejected" ? "bg-danger/15 text-danger" : "bg-warn/15 text-warn"}`}>{a.link_status === "linked" ? "Vinculada" : a.link_status === "rejected" ? "Vinculación rechazada" : "Sin verificar"}</span>
                      {a.link_code && a.link_status !== "linked" && <span className="text-muted">Código en bio: <code className="font-mono">{a.link_code}</code>{a.url ? <> · <a className="text-brand hover:underline" href={a.url} target="_blank" rel="noreferrer">comprobar perfil</a></> : null}</span>}
                      <LinkStatusButtons accountId={a.id} creatorId={id} status={a.link_status} />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted">Sin cuentas todavía (el creador no ha pasado del paso 2 del asistente).</p>
            )}
          </Card>

          <Card title="Dinero: movimientos y cobros">
            <div className="mb-4 grid gap-2 text-xs sm:grid-cols-4">
              {([["Generado", money?.generated_cents ?? 0, "bruto"], ["Disponible", money?.available_cents ?? 0, money?.reserved_cents ? `+ ${formatMoney(money.reserved_cents)} en cobro` : "sin pedir"], ["Pendiente", money?.pending_cents ?? 0, "retenido"], ["Pagado", money?.paid_net_cents ?? 0, `neto · ${formatMoney(money?.paid_gross_cents ?? 0)} bruto`]] as const).map(([l, v, hint]) => (
                <div key={l} className="rounded-lg border border-border px-3 py-2"><p className="text-muted">{l}</p><p className="text-base font-bold">{formatMoney(v)}</p><p className="text-[11px] text-muted">{hint}</p></div>
              ))}
            </div>
            <p className="label">Añadir bonus o ajuste</p>
            <AddEarningForm creatorId={id} campaigns={campaigns ?? []} />
            {creator.referred_by && <p className="help">Tiene padrino: al añadir un bonus se genera sola la comisión de referido.</p>}
            {earnings?.length ? (
              <table className="mt-4 w-full text-xs">
                <thead className="text-left text-muted"><tr><th className="py-1">Fecha</th><th>Tipo</th><th>Campaña / sound</th><th>Estado</th><th className="text-right">Importe</th><th></th></tr></thead>
                <tbody className="divide-y divide-border">
                  {earnings.map((e) => (
                    <tr key={e.id}>
                      <td className="py-1.5">{new Date(e.created_at).toLocaleDateString("es-ES")}</td>
                      <td>{earningKindLabel[e.kind]}</td>
                      <td className="text-muted">{[e.campaign_name, e.sound].filter(Boolean).join(" · ") || e.description || "—"}</td>
                      <td>{earningStatusText(e)}</td>
                      <td className="text-right font-medium">{formatMoney(e.amount_cents)}</td>
                      <td className="text-right"><EarningStatusButtons id={e.id} status={e.status} locked={!!e.payout_id} linkedToVideo={!!e.video_id} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="mt-3 text-sm text-muted">Sin movimientos todavía.</p>
            )}
            {payouts?.length ? (
              <div className="mt-4 border-t border-border pt-3 text-xs">
                <p className="label">Cobros</p>
                <ul className="divide-y divide-border">
                  {payouts.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center gap-2 py-1.5">
                      <span className="font-medium">pagar {formatMoney(payoutBreakdown(p).net_cents)}</span>
                      {p.fee_cents ? <span className="text-muted">({payoutBreakdown(p).text})</span> : null}
                      <span className="badge bg-border">{payoutStatusLabel[p.status]}</span>
                      <span className="text-muted">{new Date(p.requested_at).toLocaleDateString("es-ES")}</span>
                      {p.invoice_path && <PrivateFileLink path={p.invoice_path} label="Ver factura" />}
                      <Link href="/app/admin/dinero" className="ml-auto text-brand hover:underline">Gestionar →</Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </Card>

          <Card title="Datos de cobro (los rellena el creador)">
            {fiscal?.tax_id ? (
              <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
                <div><dt className="text-xs text-muted">{fiscal.is_company ? "Razón social" : "Nombre"}</dt><dd>{fiscal.fiscal_name}</dd></div>
                <div><dt className="text-xs text-muted">{fiscal.is_company ? "CIF" : "NIF"}</dt><dd>{fiscal.tax_id}</dd></div>
                <div className="sm:col-span-2"><dt className="text-xs text-muted">Dirección</dt><dd>{fiscal.address}, {fiscal.postal_code} {fiscal.city} ({fiscal.country})</dd></div>
                <div><dt className="text-xs text-muted">IBAN</dt><dd className="font-mono">{fiscal.iban}</dd></div>
                <div><dt className="text-xs text-muted">IVA</dt><dd>{fiscal.vat_registered ? "Sus facturas llevan IVA" : "Sin IVA"}</dd></div>
              </dl>
            ) : (
              <p className="text-sm text-muted">Todavía no los ha rellenado.</p>
            )}
          </Card>

          <Card title="Estadísticas enviadas">
            {stats?.length ? (
              <ul className="divide-y divide-border text-sm">
                {stats.map((u) => (
                  <li key={u.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span>{new Date(u.created_at).toLocaleDateString("es-ES")}</span>
                    <span className={`badge ${u.status === "reviewed" ? "bg-ok/15 text-ok" : u.status === "rejected" ? "bg-danger/15 text-danger" : "bg-warn/15 text-warn"}`}>{u.status === "reviewed" ? "Revisada" : u.status === "rejected" ? "Rechazada" : "Pendiente"}</span>
                    <PrivateFileLink path={u.video_path} label="▶ Ver grabación" />
                    <Link href="/app/admin/estadisticas?estado=all" className="ml-auto text-xs text-brand hover:underline">Revisar →</Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">No ha subido ninguna grabación.</p>
            )}
          </Card>

          <Card title="Historial de mediciones">
            {history?.length ? (
              <table className="w-full text-xs">
                <thead className="text-left text-muted"><tr><th className="py-1">Fecha</th><th>Cuenta</th><th className="text-right">Seguidores</th><th className="text-right">Mediana</th><th className="text-right">Vídeos 30d</th><th className="text-right">Sugerido</th></tr></thead>
                <tbody className="divide-y divide-border">
                  {history.map((h) => {
                    const acc = h.creator_accounts as unknown as { platform: string; handle: string };
                    return (
                      <tr key={h.id}>
                        <td className="py-1">{new Date(h.measured_at).toLocaleString("es-ES")}</td>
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
            ) : (
              <p className="text-sm text-muted">Sin mediciones automáticas.</p>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Revisión">
            <CreatorReviewForm creatorId={id} status={creator.review_status} note={creator.review_note ?? ""} />
          </Card>
          <Card title={`Avisos y penalizaciones (${strikes?.length ?? 0})`}>
            <StrikeAdmin creatorId={id} />
            {strikes?.length ? (
              <ul className="mt-3 divide-y divide-border text-xs">
                {strikes.map((st) => (
                  <li key={st.id} className="py-1.5"><span className={`badge ${st.kind === "penalty" ? "bg-danger/15 text-danger" : "bg-warn/15 text-warn"}`}>{st.kind === "penalty" ? `−${((st.amount_cents ?? 0) / -100).toFixed(2)} €` : "Aviso"}</span> {st.reason} <span className="text-muted">· {new Date(st.created_at).toLocaleDateString("es-ES")} · {st.issued_by_role === "org" ? "artista" : "admin"}</span></li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-muted">Ninguno.</p>
            )}
            {(strikes?.length ?? 0) >= 3 && <p className="mt-2 text-xs font-semibold text-danger">3 o más avisos: valora suspender el perfil desde Revisión.</p>}
          </Card>
          <Card title="Referidos">
            <p className="text-sm">Código: <code className="font-mono">{creator.referral_code ?? "—"}</code></p>
            {creator.referral_code && <p className="mt-1 break-all text-xs text-muted">{referralLink(creator.referral_code)}</p>}
            <p className="mt-2 text-sm">Invitado por: {referrer ? <Link href={`/app/admin/creadores/${referrer.user_id}`} className="text-brand hover:underline">{referrer.display_name || "creador"}</Link> : <span className="text-muted">nadie</span>}</p>
            <p className="mt-2 text-sm">Ha invitado a {referred?.length ?? 0}:</p>
            {referred?.length ? (
              <ul className="mt-1 space-y-1 text-xs">
                {referred.map((r) => (
                  <li key={r.user_id}><Link href={`/app/admin/creadores/${r.user_id}`} className="text-brand hover:underline">{r.display_name || "creador"}</Link> <span className="text-muted">· {r.review_status}</span></li>
                ))}
              </ul>
            ) : null}
          </Card>
          <Card title="Cuenta de usuario">
            <p className="text-sm text-muted">Estado: {profile.status === "active" ? "activa" : `suspendida${profile.suspended_reason ? ` (${profile.suspended_reason})` : ""}`}</p>
            <CreatorAccountStatusForm creatorId={id} status={profile.status} />
          </Card>
        </div>
      </div>
    </>
  );
}
