import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { CAMPAIGN_STATUS, orgTypeLabel } from "@/lib/org-types";
import { formatEur } from "@/lib/pricing";
import { DeleteOrgButton, EditOrgForm, InviteMemberForm, MemberRow } from "../OrgForms";
import { ViewAsButton } from "@/components/app/ViewAsButton";

export default async function AdminOrganizationDetail({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("admin");
  const { id } = await params;
  const admin = createAdminClient();
  const [{ data: org }, { data: members }, { data: campaigns }] = await Promise.all([
    admin.from("organizations").select("*").eq("id", id).maybeSingle(),
    admin.from("organization_members").select("*").eq("org_id", id).neq("status", "removed").order("invited_at"),
    admin.from("campaigns").select("*").eq("org_id", id).order("created_at", { ascending: false }),
  ]);
  if (!org) notFound();

  return (
    <>
      <PageTitle
        title={org.name}
        intro={`${orgTypeLabel(org.type)} · alta el ${new Date(org.created_at).toLocaleDateString("es-ES")} · saldo ${formatEur(org.balance_cents)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/app/admin/campanas/nueva?org=${org.id}`} className="btn-primary">+ Nueva campaña</Link>
            <Link href="/app/admin/artistas" className="btn-ghost">← Volver</Link>
          </div>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
        <div className="space-y-6">
          <Card title="Equipo (quién entra al panel)">
            <p className="mb-3 text-sm text-muted">Cada persona tiene su cuenta y ve lo mismo: las campañas de {org.name}. Invita con nombre y email; te damos un enlace de acceso para mandárselo.</p>
            <InviteMemberForm orgId={org.id} />
            {members?.length ? (
              <ul className="mt-4 divide-y divide-border">
                {members.map((m) => (
                  <MemberRow key={m.id} id={m.id} orgId={org.id} name={m.full_name ?? ""} email={m.email} role={m.role} status={m.status} extra={m.user_id ? <ViewAsButton userId={m.user_id} label="Ver su panel" /> : null} />
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-sm text-muted">Nadie todavía.</p>
            )}
          </Card>

          <Card title="Campañas">
            {campaigns?.length ? (
              <ul className="divide-y divide-border text-sm">
                {campaigns.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center gap-2 py-2.5">
                    <div className="min-w-0 flex-1">
                      <Link href={`/app/admin/campanas/${c.id}`} className="font-medium text-brand hover:underline">{c.name}</Link>
                      <p className="text-xs text-muted">{[c.artist_name, c.song_title].filter(Boolean).join(" – ") || "—"}{c.budget_cents ? ` · ${formatEur(c.budget_cents)}` : ""}</p>
                    </div>
                    <span className={`badge ${CAMPAIGN_STATUS[c.status].light}`}>{CAMPAIGN_STATUS[c.status].label}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Sin campañas. Crea la primera con el botón de arriba.</p>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Datos de la organización">
            <EditOrgForm org={org} />
          </Card>
          <Card title="Zona peligrosa">
            <DeleteOrgButton id={org.id} name={org.name} />
          </Card>
        </div>
      </div>
    </>
  );
}
