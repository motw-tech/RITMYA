import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, PageTitle, StatusBadge } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { AUDIENCE_COUNTRIES, formatEur, formatNumber } from "@/lib/pricing";
import { AccessLinkButton } from "../../artistas/AccessLinkButton";
import { DeleteCreatorButton } from "../DeleteCreatorButton";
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
            <CreatorAdminForms.Profile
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
                internal_rating: creator.internal_rating,
                internal_note: creator.internal_note ?? "",
              }}
            />
          </Card>

          <Card title="Cuentas y cifras (editables)">
            {accounts?.length ? (
              <div className="divide-y divide-border">
                {accounts.map((a) => (
                  <CreatorAdminForms.AccountRow key={a.id} creatorId={id} account={a} scrapingEnabled={scrapingEnabled} />
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted">Sin cuentas todavía (el creador no ha pasado del paso 2 del asistente).</p>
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
          <Card title="Cuenta de usuario">
            <p className="text-sm text-muted">Estado: {profile.status === "active" ? "activa" : `suspendida${profile.suspended_reason ? ` (${profile.suspended_reason})` : ""}`}</p>
            <CreatorAdminForms.AccountStatus creatorId={id} status={profile.status} />
          </Card>
        </div>
      </div>
    </>
  );
}
