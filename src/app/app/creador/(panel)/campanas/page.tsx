import { Banner, EmptyState } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";

const FILTERS = ["Todas", "Música", "Marcas", "Para ti"];

export default async function CreatorCampaigns() {
  await requireRole("creator");
  return (
    <>
      <Banner icon="campaigns" title="Nuestras" highlight="campañas" subtitle="Canciones que buscan creadores como tú. Precio fijo por vídeo aprobado, bonus si lo petas." />
      <div className="mb-5 flex flex-wrap gap-2">
        {FILTERS.map((f, i) => (
          <span key={f} className="vz-chip" data-on={i === 0}>{f}</span>
        ))}
      </div>
      <EmptyState icon="campaigns" title="Todavía no hay campañas abiertas" text="Estamos cerrando las primeras con artistas y sellos. Te avisamos por email y aquí en cuanto haya una que encaje con tu contenido." />
    </>
  );
}
