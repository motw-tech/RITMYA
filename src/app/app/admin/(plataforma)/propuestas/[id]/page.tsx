import { notFound } from "next/navigation";
import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCommissions, getServicePrices } from "@/lib/config";
import { siteUrl } from "@/lib/env";
import { must } from "@/lib/must";
import { formatDateEs, formatDateTimeEs } from "@/lib/dates";
import { formatMoney } from "@/lib/pricing";
import { draftFromSaved, prizeCapFromConfig, PROPOSAL_STATUS, proposalStatus, readGeneralDiscount, readLines, todayMadrid } from "@/lib/proposals";
import { uuid } from "@/lib/validation";
import { ProposalForm } from "../ProposalForm";
import { ProposalActions } from "../ProposalActions";

export default async function ProposalDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireRole("admin");
  const { id } = await params;
  const { creada } = await searchParams;
  if (!uuid().safeParse(id).success) notFound();
  const canManage = hasPermission(s.profile, "platform.manage");
  const [p, prices, commissions] = await Promise.all([createAdminClient().from("proposals").select("*").eq("id", id).maybeSingle().then((r) => must(r, "propuesta")), getServicePrices(), getCommissions()]);
  if (!p) notFound();
  const today = todayMadrid();
  const shown = proposalStatus(p, today);
  const st = PROPOSAL_STATUS[shown];
  const lines = readLines(p.lines);
  const link = `${siteUrl()}/propuesta/${p.token}`;

  return (
    <>
      <PageTitle
        title={p.recipient_company || p.recipient_name}
        back={{ href: "/app/admin/propuestas", label: "Propuestas" }}
        meta={[
          { label: "Estado", value: <span className={`badge ${st.tone}`}>{st.label}</span> },
          { label: "Total sin IVA", value: formatMoney(Number(p.total_cents)) },
          { label: "Válida hasta", value: formatDateEs(`${p.valid_until}T12:00:00Z`) },
          ...(p.sent_at ? [{ label: "Enviada", value: formatDateTimeEs(p.sent_at) }] : []),
          ...(p.accepted_at ? [{ label: "Aceptada", value: formatDateTimeEs(p.accepted_at) }] : []),
        ]}
      />
      {creada && <p role="status" className="mb-4 rounded-md bg-ok/10 px-4 py-2 text-sm text-ok">Propuesta creada. Copia el enlace o envíala por correo.</p>}
      <div className="mb-6">
        <ProposalActions id={p.id} link={link} email={p.recipient_email} name={p.recipient_name} status={p.status as "draft" | "sent" | "accepted"} expired={shown === "expired"} canManage={canManage} />
      </div>
      {p.status === "accepted" ? (
        <p className="text-sm text-muted">Aceptada: es lo que firmó el cliente y ya no se puede cambiar. Si hace falta otra, crea una nueva.</p>
      ) : canManage ? (
        <ProposalForm
          id={p.id}
          initial={{ recipient_name: p.recipient_name, recipient_company: p.recipient_company ?? "", recipient_email: p.recipient_email ?? "", notes: p.notes ?? "", valid_until: p.valid_until, draft: draftFromSaved(lines, readGeneralDiscount(p)) }}
          prices={prices}
          prizePct={Number(p.prize_pct)}
          servicePct={Number(p.service_pct)}
          savedLines={lines}
          prizeCapCents={prizeCapFromConfig(commissions.prize_pool_max_eur)}
        />
      ) : (
        <p className="text-sm text-muted">No tienes permiso para editar propuestas. Puedes verla con el enlace.</p>
      )}
    </>
  );
}
