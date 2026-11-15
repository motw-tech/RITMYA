import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { scrapingEnabled } from "@/lib/scraping/apify";
import { NewCreatorForm } from "./NewCreatorForm";

export default async function NewCreatorPage() {
  const s = await requireRole("admin");
  return (
    <>
      <PageTitle title="Nuevo creador" intro="Alta manual. El creador recibe un email para fijar su contraseña si marcas la invitación." back={{ href: "/app/admin/creadores", label: "Creadores" }} />
      {hasPermission(s.profile, "platform.manage") ? <NewCreatorForm scrapingPlatforms={(["tiktok", "instagram", "youtube"] as const).filter((p) => scrapingEnabled(p))} /> : <p role="status" className="mb-4 rounded-lg border border-border bg-surface px-4 py-3 text-sm text-muted">Solo puedes consultar: no tienes el permiso «Gestionar campañas, creadores y vinculaciones».</p>}
    </>
  );
}
