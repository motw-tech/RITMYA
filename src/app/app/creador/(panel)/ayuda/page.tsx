import { Banner } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getPanelContent } from "@/lib/config";
import { HelpCenter } from "./HelpCenter";

export default async function CreatorHelp() {
  await requireRole("creator");
  const panel = await getPanelContent();
  return (
    <>
      <Banner icon="help" title="Centro de" highlight="ayuda" subtitle="Cobros, campañas, verificación y normas. Si no lo encuentras, escríbenos: somos personas, no un bot." />
      <HelpCenter faq={panel.help_faq} guides={panel.help_guides} rules={panel.help_rules} supportEmail={panel.support_email} whatsapp={panel.support_whatsapp} />
    </>
  );
}
