import Link from "next/link";
import { Card, KpiTile, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { systemHealth } from "@/lib/health";
import { primaryAccount } from "@/lib/creators";
import { formatEur, formatMoney, formatNumber } from "@/lib/pricing";
import { payoutBreakdown } from "@/lib/money";
import { LinkStatusButtons, PrivateFileLink } from "./dinero/AdminMoneyForms";
import { QuickReview } from "./InboxActions";
import { ViewAsButton } from "@/components/app/ViewAsButton";
import { CampaignReviewInbox } from "./campanas/RevisionCampanas";

export default async function AdminInbox() {
  await requireRole("admin");
  const admin = createAdminClient();
  const [health, { data: pendingCreators }, { data: links }, { data: stats }, { data: payouts }, { data: apps }, { data: messages }, counts] = await Promise.all([
    systemHealth(),
    admin.from("creators").select("*").eq("review_status", "pending").order("updated_at", { ascending: true }).limit(20),
    admin.from("creator_accounts").select("*").eq("link_status", "pending").not("link_code", "is", null).order("link_requested_at", { ascending: true }).limit(20),
    admin.from("stats_uploads").select("id, creator_id, created_at, video_path").eq("status", "pending").order("created_at").limit(20),
    admin.from("payouts").select("*").in("status", ["requested", "invoice_received"]).order("requested_at").limit(20),
    admin.from("campaign_applications").select("id, campaign_id, creator_id, created_at").eq("status", "requested").order("created_at").limit(20),
    admin.from("contact_messages").select("id, name, kind, message, created_at").eq("handled", false).order("created_at", { ascending: false }).limit(5),
    Promise.all([
      admin.from("creators").select("user_id", { count: "exact", head: true }),
      admin.from("creators").select("user_id", { count: "exact", head: true }).eq("review_status", "approved"),
      admin.from("organizations").select("id", { count: "exact", head: true }),
      admin.from("campaigns").select("id", { count: "exact", head: true }).in("status", ["approved", "active"]),
    ]),
  ]);
  // Atajos "ver como": un creador aprobado (o el último) y una persona de alguna organización.
  const [{ data: sampleCreator }, { data: sampleMember }] = await Promise.all([
    admin.from("creators").select("user_id, display_name, review_status").order("review_status", { ascending: true }).order("updated_at", { ascending: false }).limit(1).maybeSingle(),
    admin.from("organization_members").select("user_id, full_name, org_id").eq("status", "active").not("user_id", "is", null).order("joined_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const sampleOrg = sampleMember ? (await admin.from("organizations").select("name").eq("id", sampleMember.org_id).maybeSingle()).data : null;
  const ids = [...new Set([...(pendingCreators ?? []).map((c) => c.user_id), ...(links ?? []).map((l) => l.creator_id), ...(stats ?? []).map((s) => s.creator_id), ...(payouts ?? []).map((p) => p.creator_id), ...(apps ?? []).map((a) => a.creator_id)])];
  const [{ data: accounts }, { data: names }, { data: campaigns }] = await Promise.all([
    ids.length ? admin.from("creator_accounts").select("*").in("creator_id", ids) : Promise.resolve({ data: [] as never[] }),
    ids.length ? admin.from("creators").select("user_id, display_name").in("user_id", ids) : Promise.resolve({ data: [] as never[] }),
    apps?.length ? admin.from("campaigns").select("id, name").in("id", apps.map((a) => a.campaign_id)) : Promise.resolve({ data: [] as never[] }),
  ]);
  const name = (id: string) => names?.find((n) => n.user_id === id)?.display_name || id.slice(0, 8);
  const healthOk = health.every((h) => h.ok);
  const total = (pendingCreators?.length ?? 0) + (links?.length ?? 0) + (stats?.length ?? 0) + (payouts?.length ?? 0) + (apps?.length ?? 0) + (messages?.length ?? 0);

  return (
    <>
      <PageTitle title="Bandeja" intro={total ? `${total} cosa${total > 1 ? "s" : ""} esperando tu decisión.` : "Nada pendiente. Todo al día."} />
      {/* Campañas propuestas o editadas por las organizaciones, cambios y ampliaciones de bolsa (#144, #48). */}
      <CampaignReviewInbox />

      {!healthOk && (
        <div className="mb-6 rounded-[var(--radius-card)] border border-warn/40 bg-warn/5 p-4 text-sm">
          <p className="font-semibold">Configuración pendiente</p>
          <ul className="mt-1 space-y-1">
            {health.filter((h) => !h.ok).map((h) => (
              <li key={h.label}><strong>{h.label}:</strong> <span className="text-muted">{h.detail}</span></li>
            ))}
          </ul>
        </div>
      )}

      <div className="space-y-6">
        <Card title={`Creadores por aprobar (${pendingCreators?.length ?? 0})`}>
          {pendingCreators?.length ? (
            <ul className="divide-y divide-border">
              {pendingCreators.map((c) => {
                const main = primaryAccount((accounts ?? []).filter((a) => a.creator_id === c.user_id));
                return (
                  <li key={c.user_id} className="grid gap-3 py-3 md:grid-cols-[1fr_auto]">
                    <div className="text-sm">
                      <Link href={`/app/admin/creadores/${c.user_id}`} className="font-semibold text-brand hover:underline">{c.display_name || "(sin nombre)"}</Link>
                      <p className="text-xs text-muted">
                        {main ? <a href={main.url ?? "#"} target="_blank" rel="noreferrer" className="hover:underline">{main.platform} @{main.handle}</a> : "sin cuenta"} · {formatNumber(main?.median_views_30d)} views medias · {formatEur(c.price_cents)}/vídeo · {c.niches.join(", ") || "sin nicho"} · audiencia {c.audience_country}
                      </p>
                    </div>
                    <QuickReview creatorId={c.user_id} />
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted">Ninguno pendiente.</p>
          )}
        </Card>

        {(links?.length ?? 0) > 0 && (
          <Card title={`Cuentas por verificar (${links?.length})`}>
            <ul className="divide-y divide-border">
              {links!.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
                  <div className="min-w-0 flex-1">
                    <Link href={`/app/admin/creadores/${a.creator_id}`} className="font-medium text-brand hover:underline">{name(a.creator_id)}</Link>
                    <p className="text-xs text-muted">{a.platform} @{a.handle} · código <code className="font-mono">{a.link_code}</code> · {a.url && <a href={a.url} target="_blank" rel="noreferrer" className="text-brand hover:underline">comprobar bio</a>}</p>
                  </div>
                  <LinkStatusButtons accountId={a.id} creatorId={a.creator_id} status={a.link_status} />
                </li>
              ))}
            </ul>
          </Card>
        )}

        {(apps?.length ?? 0) > 0 && (
          <Card title={`Creadores que piden entrar en campañas (${apps?.length})`}>
            <ul className="divide-y divide-border text-sm">
              {apps!.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="flex-1"><Link href={`/app/admin/creadores/${a.creator_id}`} className="font-medium text-brand hover:underline">{name(a.creator_id)}</Link> → {campaigns?.find((c) => c.id === a.campaign_id)?.name ?? "campaña"}</span>
                  <Link href={`/app/admin/campanas/${a.campaign_id}`} className="btn-secondary text-xs">Decidir</Link>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {(payouts?.length ?? 0) > 0 && (
          <Card title={`Cobros en curso (${payouts?.length})`}>
            <ul className="divide-y divide-border text-sm">
              {payouts!.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="flex-1"><Link href={`/app/admin/creadores/${p.creator_id}`} className="font-medium text-brand hover:underline">{name(p.creator_id)}</Link> · pagar {formatMoney(payoutBreakdown(p).net_cents)}{p.fee_cents ? ` (${formatMoney(p.amount_cents)} bruto)` : ""} · {p.invoice_path ? <PrivateFileLink path={p.invoice_path} label="factura recibida" /> : "esperando factura"}</span>
                  <Link href="/app/admin/dinero" className="btn-secondary text-xs">Gestionar</Link>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {(stats?.length ?? 0) > 0 && (
          <Card title={`Grabaciones de estadísticas por revisar (${stats?.length})`}>
            <ul className="divide-y divide-border text-sm">
              {stats!.map((u) => (
                <li key={u.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="flex-1"><Link href={`/app/admin/creadores/${u.creator_id}`} className="font-medium text-brand hover:underline">{name(u.creator_id)}</Link> · {new Date(u.created_at).toLocaleDateString("es-ES")} · <PrivateFileLink path={u.video_path} label="▶ ver" /></span>
                  <Link href="/app/admin/estadisticas" className="btn-secondary text-xs">Revisar</Link>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {(messages?.length ?? 0) > 0 && (
          <Card title="Últimos mensajes sin atender">
            <ul className="divide-y divide-border text-sm">
              {messages!.map((m) => (
                <li key={m.id} className="py-2">
                  <p className="font-medium">{m.name} <span className="text-muted">· {m.kind} · {new Date(m.created_at).toLocaleDateString("es-ES")}</span></p>
                  <p className="line-clamp-2 text-xs text-muted">{m.message}</p>
                </li>
              ))}
            </ul>
            <Link href="/app/admin/mensajes" className="btn-ghost mt-2 text-xs">Ver todos</Link>
          </Card>
        )}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiTile label="Creadores registrados" value={String(counts[0].count ?? 0)} />
          <KpiTile label="Creadores aprobados" value={String(counts[1].count ?? 0)} />
          <KpiTile label="Artistas y sellos" value={String(counts[2].count ?? 0)} />
          <KpiTile label="Campañas abiertas" value={String(counts[3].count ?? 0)} />
        </div>
        <Card title="Ver la plataforma como la ven ellos">
          <p className="mb-3 text-sm text-muted">Abre el panel de un creador o de una organización tal y como lo ven ellos, sin poder tocar nada. Para salir, usa la barra naranja de arriba.</p>
          <div className="flex flex-wrap gap-2">
            {sampleCreator ? <ViewAsButton userId={sampleCreator.user_id} label={`Como creador (${sampleCreator.display_name ?? "creador"})`} className="btn-secondary text-xs" /> : <span className="text-xs text-muted">Aún no hay creadores.</span>}
            {sampleMember?.user_id ? <ViewAsButton userId={sampleMember.user_id} label={`Como artista/sello (${sampleOrg?.name ?? sampleMember.full_name ?? "equipo"})`} className="btn-secondary text-xs" /> : <span className="text-xs text-muted">Aún no hay organizaciones con equipo: créala en Artistas y sellos.</span>}
          </div>
          <p className="help">También puedes entrar desde cualquier creador (Creadores → Ver panel) o desde cada persona del equipo de una organización.</p>
        </Card>
        <div className="flex flex-wrap gap-2">
          <Link href="/app/admin/artistas/nueva" className="btn-primary text-xs">+ Nueva organización</Link>
          <Link href="/app/admin/campanas/nueva" className="btn-secondary text-xs">+ Nueva campaña</Link>
          <Link href="/app/admin/creadores/nuevo" className="btn-secondary text-xs">+ Creador a mano</Link>
          {healthOk && <span className="ml-auto self-center text-xs text-ok">Sistema configurado ✓</span>}
        </div>
      </div>
    </>
  );
}
