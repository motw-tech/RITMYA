import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { DEFAULT_PANEL, getPanelContent } from "@/lib/config";
import { PanelForm } from "./PanelForm";

export default async function AdminPanelContent() {
  await requireRole("admin");
  const panel = await getPanelContent();
  return (
    <>
      <PageTitle title="Panel de creador" intro="Lo que ven los creadores dentro de su panel: enlace a la comunidad, textos de cobros y estadísticas, y el centro de ayuda (normas, preguntas y guías)." />
      <PanelForm initial={panel} defaults={DEFAULT_PANEL} />
    </>
  );
}
