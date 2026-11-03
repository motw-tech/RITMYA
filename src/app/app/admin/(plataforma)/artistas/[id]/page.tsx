import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { CAMPAIGN_STATUS, orgTypeLabel } from "@/lib/org-types";
import { formatEur } from "@/lib/pricing";
import { DeleteOrgButton, EditOrgForm, InviteMemberForm, MemberRow } from "../OrgForms";
import { ViewAsButton } from "@/components/app/ViewAsButton";
import { OrgInvoiceRowActions, OrgInvoiceUpload, OrgTransactionForm } from "../OrgMoneyForms";
import { PrivateFileLink } from "../../dinero/AdminMoneyForms";
import { ORG_TX_LABEL } from "@/lib/economics";

export default async function AdminOrganizationDetail({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("admin");
  const { id } = await params;
  const admin = createAdminClient();
  const [{ data: org }, { data: members }, { data: campaigns }, { data: txs }, { data: invoices }] = await Promise.all([
    admin.from("organizations").select("*").eq("id", id).maybeSingle(),
    admin.from("organization_members").select("*").eq("org_id", id).neq("status", "removed").order("invited_at"),
    admin.from("campaigns").select("*").eq("org_id", id).order("created_at", { ascending: false }),
    admin.from("org_transactions").select("*").eq("org_id", id).order("created_at", { ascending: false }).limit(100),
    admin.from("org_invoices").select("*").eq("org_id", id).order("issued_at", { ascending: false }),
  ]);
  if (!org) notFound();
  const balance = (txs ?? []).reduce((a, t) => a + t.amount_cents, 0);

  return (
    <>
      <PageTitle
        title={org.name}
        intro={`${orgTypeLabel(org.type)} · alta el ${new Date(org.created_at).toLocaleDateString("es-ES")} · saldo ${formatEur(balance)}`}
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
          <Card title={`Saldo: ${formatEur(balance)}`}>
            <p className="mb-3 text-xs text-muted">Ingresos que recibes de la organización, devoluciones y ajustes. Cada vídeo aprobado genera su cargo automáticamente. El motivo lo ve la organización en «Saldo y facturas».</p>
            <OrgTransactionForm orgId={org.id} servicePct={Number(org.service_pct ?? 20)} />
            {txs?.length ? (
              <ul className="mt-4 divide-y divide-border text-xs">
                {txs.map((t) => (
                  <li key={t.id} className="flex items-center gap-2 py-1.5">
                    <span className="flex-1">
                      <span className="font-medium">{ORG_TX_LABEL[t.kind]}</span>
                      <span className="text-muted"> · {new Date(t.created_at).toLocaleDateString("es-ES")}{t.reason ? ` · ${t.reason}` : ""}</span>
                    </span>
                    <span className={`font-semibold ${t.amount_cents < 0 ? "text-danger" : "text-ok"}`}>{t.amount_cents > 0 ? "+" : ""}{formatEur(t.amount_cents)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>

          <Card title="Facturas a la organización">
            <p className="mb-3 text-xs text-muted">Sube el PDF de cada factura que les emitas; la ven y descargan desde su panel y reciben un aviso por email.</p>
            <OrgInvoiceUpload orgId={org.id} />
            {invoices?.length ? (
              <ul className="mt-4 divide-y divide-border text-xs">
                {invoices.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-2 py-1.5">
                    <span className="flex-1"><span className="font-medium">{i.number}</span> · {formatEur(i.amount_cents)} · {new Date(i.issued_at).toLocaleDateString("es-ES")}{i.concept ? ` · ${i.concept}` : ""} · <PrivateFileLink path={i.file_path} label="PDF" /></span>
                    <span className={`badge ${i.status === "paid" ? "bg-ok/15 text-ok" : "bg-warn/15 text-warn"}`}>{i.status === "paid" ? "Pagada" : "Pendiente"}</span>
                    <OrgInvoiceRowActions id={i.id} orgId={org.id} status={i.status} />
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>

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
