import { Banner } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getCommissions, getPanelContent } from "@/lib/config";
import { fillPanelText } from "@/lib/panel-content";
import { HelpCenter } from "./HelpCenter";

export const metadata = { title: "Ayuda" };

export default async function CreatorHelp() {
  await requireRole("creator");
  const [panel, com] = await Promise.all([getPanelContent(), getCommissions()]);
  // Los textos llevan marcadores ({fee_pct}…): se rellenan con el % de gestión configurado (#106).
  const vars = { fee_pct: com.creator_withdraw_pct, payout_min: panel.payout_min_eur, payout_days: panel.payout_days };
  const faq = panel.help_faq.map((f) => ({ ...f, a: fillPanelText(f.a, vars) }));
  return (
    <>
      <Banner icon="help" title="Centro de" highlight="ayuda" subtitle="Cobros, campañas, verificación y normas. Si no lo encuentras, escríbenos: somos personas, no un bot." />
      <HelpCenter faq={faq} guides={panel.help_guides} rules={panel.help_rules} supportEmail={panel.support_email} whatsapp={panel.support_whatsapp} />
    </>
  );
}
