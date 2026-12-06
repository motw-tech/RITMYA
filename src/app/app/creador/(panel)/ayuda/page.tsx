import { PageTitle } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getCommissions, getPanelContent } from "@/lib/config";
import { fillPanelText, panelHelpVars, PAYOUT_WHEN, payWhenText } from "@/lib/panel-content";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { PUBLISH_GRACE_DAYS } from "@/lib/creator/rules";
import { HelpCenter } from "./HelpCenter";
import { MyIncidents } from "./MyIncidents";
import { getMyIncidents } from "@/lib/creator/incidents";

export const metadata = { title: "Ayuda" };

export default async function CreatorHelp() {
  const s = await requireRole("creator");
  const [panel, com, flow, incidents] = await Promise.all([getPanelContent(), getCommissions(), getCampaignFlow(), getMyIncidents(s.userId)]);
  // Los textos llevan marcadores ({fee_pct}, {bonus_day}…): se rellenan con la configuración real (#106). {payout_days}
  // vale lo mismo que en Mi cartera: el cobro se pide cuando se quiera (#235).
  const vars = { fee_pct: com.early_payout_pct, payout_wait: com.payout_wait_days, payout_min: panel.payout_min_eur, payout_days: PAYOUT_WHEN, bonus_day: flow.bonus_day, publish_days: flow.publish_days, expire_days: PUBLISH_GRACE_DAYS, pay_when: payWhenText(flow.pay_on), early_min: com.early_payout_min_eur, bank_fee: com.bank_transfer_fee_eur, more: panelHelpVars(com, flow) };
  const fill = (t: string) => fillPanelText(t, vars);
  const faq = panel.help_faq.map((f) => ({ ...f, a: fill(f.a) }));
  const guides = panel.help_guides.map((g) => ({ ...g, text: fill(g.text ?? "") }));
  const rules = panel.help_rules.map(fill);
  return (
    <>
      <PageTitle title="Ayuda" subtitle="Si no lo encuentras, escríbenos: somos personas, no un bot." subtitleInApp />
      <HelpCenter faq={faq} guides={guides} rules={rules} supportEmail={panel.support_email} whatsapp={panel.support_whatsapp} incidents={<MyIncidents incidents={incidents} />} />
    </>
  );
}
