import { redirect } from "next/navigation";
import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { getCommissions, getServicePrices } from "@/lib/config";
import { addDays, prizeCapFromConfig, todayMadrid } from "@/lib/proposals";
import { ProposalForm } from "../ProposalForm";

export default async function NewProposal() {
  const s = await requireRole("admin");
  if (!hasPermission(s.profile, "platform.manage")) redirect("/app/admin/propuestas");
  const [prices, commissions] = await Promise.all([getServicePrices(), getCommissions()]);
  return (
    <>
      <PageTitle title="Nueva propuesta" back={{ href: "/app/admin/propuestas", label: "Propuestas" }} intro="El total se calcula mientras escribes. Al crearla tendrás el enlace para compartirla o enviarla por correo." />
      <ProposalForm
        initial={{ recipient_name: "", recipient_company: "", recipient_email: "", notes: "", valid_until: addDays(todayMadrid(), 30), draft: { budget_eur: 1000, budget_discount: null, service: "none", service_discount: null, extras: [], discount: null } }}
        prices={prices}
        prizePct={Number(commissions.prize_pool_pct) || 0}
        servicePct={Number(commissions.artist_pct) || 0}
        prizeCapCents={prizeCapFromConfig(commissions.prize_pool_max_eur)}
      />
    </>
  );
}
