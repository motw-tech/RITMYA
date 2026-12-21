import Link from "next/link";
import { Banner, Notice, Panel } from "@/components/app/creator/ui";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { requireEventsEnabled } from "@/lib/event-flow";
import { getMyOrg } from "@/lib/orgs";
import { EventForm } from "../EventForm";

export const metadata = { title: "Nuevo evento" };

export default async function NewOrgEvent() {
  requireEventsEnabled();
  const s = await requireRole("artist");
  const bundle = await getMyOrg(s);
  if (!bundle) {
    return (
      <>
        <Banner icon="ticket" title="Nuevo" highlight="evento" />
        <Notice tone="warn" title="Tu cuenta no pertenece a ninguna organización">Escríbenos y te añadimos al equipo.</Notice>
      </>
    );
  }
  return (
    <>
      <Link href="/app/artista/eventos" className="mb-4 inline-flex min-h-11 items-center gap-1 text-xs text-muted hover:text-foreground"><Icon name="arrow" size={14} className="rotate-180" /> Todos los eventos</Link>
      <Banner icon="ticket" title="Nuevo" highlight="evento" subtitle={`Para ${bundle.org.name}. Listening party, concierto, grabación con influencers u otro evento: dinos qué contenido buscas, tu presupuesto y la ciudad, y Ritmya lo activa.`} />
      <Panel>
        <EventForm orgId={bundle.org.id} />
      </Panel>
    </>
  );
}
