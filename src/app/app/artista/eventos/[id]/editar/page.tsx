import Link from "next/link";
import { notFound } from "next/navigation";
import { Banner, Notice, Panel } from "@/components/app/creator/ui";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { getMyOrg } from "@/lib/orgs";
import { createClient } from "@/lib/supabase/server";
import { canEditEvent } from "@/lib/events";
import { EventForm } from "../../EventForm";

export const metadata = { title: "Editar evento" };

export default async function EditOrgEvent({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireRole("artist");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: event } = await supabase.from("events").select("*").eq("id", id).maybeSingle();
  if (!event) notFound();
  // La organización sale del evento (los enlaces de los avisos abren aunque no sea la activa).
  const bundle = await getMyOrg(s, { orgId: event.org_id });
  if (!bundle || bundle.org.id !== event.org_id) notFound();
  const no = canEditEvent(event.status);
  return (
    <>
      <Link href={`/app/artista/eventos/${event.id}`} className="mb-4 inline-flex min-h-11 items-center gap-1 text-xs text-white/60 hover:text-white"><Icon name="arrow" size={14} className="rotate-180" /> Volver al evento</Link>
      <Banner icon="ticket" title="Editar" highlight="evento" subtitle={event.title} />
      {event.review_note && <div className="mb-6"><Notice tone="warn" title="Viralizamos te pide cambios">{event.review_note}</Notice></div>}
      {no ? <Notice tone="info">{no}</Notice> : <Panel><EventForm orgId={event.org_id} event={event} /></Panel>}
    </>
  );
}
