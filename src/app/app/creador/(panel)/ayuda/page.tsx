import { Banner } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getCommissions, getPanelContent } from "@/lib/config";
import { fillPanelText, PAYOUT_WHEN, payWhenText } from "@/lib/panel-content";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { PUBLISH_GRACE_DAYS } from "@/lib/creator/rules";
import { HelpCenter } from "./HelpCenter";

export const metadata = { title: "Ayuda" };

export default async function CreatorHelp() {
  await requireRole("creator");
  const [panel, com, flow] = await Promise.all([getPanelContent(), getCommissions(), getCampaignFlow()]);
  // Los textos llevan marcadores ({fee_pct}, {bonus_day}…): se rellenan con la configuración real (#106). {payout_days}
  // vale lo mismo que en Mi dinero: el cobro se pide cuando se quiera (#235).
  const vars = { fee_pct: com.early_payout_pct, payout_wait: com.payout_wait_days, payout_min: panel.payout_min_eur, payout_days: PAYOUT_WHEN, bonus_day: flow.bonus_day, publish_days: flow.publish_days, expire_days: PUBLISH_GRACE_DAYS, pay_when: payWhenText(flow.pay_on), early_min: com.early_payout_min_eur, bank_fee: com.bank_transfer_fee_eur };
  const fill = (t: string) => fillPanelText(t, vars);
  const faq = panel.help_faq.map((f) => ({ ...f, a: fill(f.a) }));
  const guides = panel.help_guides.map((g) => ({ ...g, text: fill(g.text ?? "") }));
  const rules = panel.help_rules.map(fill);
  return (
    <>
      <Banner icon="help" title="Centro de" highlight="ayuda" subtitle="Cobros, campañas, verificación y normas. Si no lo encuentras, escríbenos: somos personas, no un bot." />
      <HelpCenter faq={faq} guides={guides} rules={rules} supportEmail={panel.support_email} whatsapp={panel.support_whatsapp} />
    </>
  );
}
