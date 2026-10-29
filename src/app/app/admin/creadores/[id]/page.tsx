import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, PageTitle, StatusBadge } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatEur, formatNumber } from "@/lib/pricing";
import { CreatorAdminForms } from "./CreatorAdminForms";

export default async function AdminCreatorDetail({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("admin");
  const { id } = await params;
  const admin = createAdminClient();
  const [{ data: creator }, { data: profile }, { data: accounts }, { data: history }, { data: userRes }] = await Promise.all([
    admin.from("creators").select("*").eq("user_id", id).maybeSingle(),
    admin.from("profiles").select("*").eq("id", id).maybeSingle(),
    admin.from("creator_accounts").select("*").eq("creator_id", id).order("created_at"),
    admin.from("creator_metrics_history").select("*, creator_accounts!inner(creator_id, platform, handle)").eq("creator_accounts.creator_id", id).order("measured_at", { ascending: false }).limit(20),
    admin.auth.admin.getUserById(id),
  ]);
  if (!creator || !profile) notFound();
  const email = userRes?.user?.email ?? "";
  const scrapingEnabled = !!process.env.APIFY_TOKEN;

  return (
    <>
      <PageTitle
        title={creator.display_name || "(sin nombre)"}
        intro={`${email} · ${profile.country ?? ""} · alta el ${new Date(creator.created_at).toLocaleDateString("es-ES")}`}
        actions={
          <div className="flex items-center gap-2">
            <StatusBadge status={creator.review_status} />
            <Link href="/app/admin/creadores" className="btn-ghost">← Volver</Link>
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Cuentas y métricas">
            {accounts?.length ? (
              <ul className="divide-y divide-border text-sm">
                {accounts.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div>
                      <a className="font-medium capitalize hover:underline" href={a.url ?? "#"} target="_blank" rel="noreferrer">{a.platform} · @{a.handle}</a>
                      <p className="text-xs text-muted">
                        {formatNumber(a.followers)} seguidores · mediana {formatNumber(a.median_views_30d)} · media {formatNumber(a.mean_views_30d)} · {a.videos_30d ?? "?"} vídeos/30d · {a.verified ? "verificado" : "sin verificar"}
                        {a.measured_at ? ` · ${new Date(a.measured_at).toLocaleString("es-ES")}` : ""}
                      </p>
                    </div>
                    <CreatorAdminForms.AccountActions creatorId={id} account={a} scrapingEnabled={scrapingEnabled} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Sin cuentas.</p>
            )}
          </Card>

          <Card title="Contenido">
            <p className="text-sm"><span className="text-muted">Nicho:</span> {creator.niches.join(", ") || "—"} · <span className="text-muted">Idioma:</span> {creator.content_language} · <span className="text-muted">UGC:</span> {creator.accepts_ugc ? "sí" : "no"}</p>
            {creator.portfolio_urls.length > 0 && (
              <ul className="mt-2 space-y-1 text-sm">
                {creator.portfolio_urls.map((u) => (<li key={u}><a className="text-brand hover:underline" href={u} target="_blank" rel="noreferrer">{u}</a></li>))}
              </ul>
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
            <CreatorAdminForms.Review creatorId={id} status={creator.review_status} note={creator.review_note ?? ""} />
          </Card>
          <Card title="Precio y notas internas">
            <CreatorAdminForms.Edit creatorId={id} suggestedEur={creator.suggested_price_cents ? creator.suggested_price_cents / 100 : null} priceEur={creator.price_cents ? creator.price_cents / 100 : null} rating={creator.internal_rating} note={creator.internal_note ?? ""} />
          </Card>
          <Card title="Cuenta de usuario">
            <p className="text-sm text-muted">Estado: {profile.status === "active" ? "activa" : `suspendida${profile.suspended_reason ? ` (${profile.suspended_reason})` : ""}`}</p>
            <CreatorAdminForms.AccountStatus creatorId={id} status={profile.status} />
          </Card>
        </div>
      </div>
    </>
  );
}
