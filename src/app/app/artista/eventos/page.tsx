import Link from "next/link";
import { Banner, EmptyState, Notice } from "@/components/app/creator/ui";
import { CampaignCover } from "@/components/app/creator/CampaignCover";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { requireEventsEnabled } from "@/lib/event-flow";
import { getMyOrg } from "@/lib/orgs";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAll, inChunks } from "@/lib/paginate";
import { eventKindLabel, eventPhase, formatEventDate, spotsLeft } from "@/lib/events";

export const metadata = { title: "Eventos" };

/** Eventos de la organización: grabaciones, conciertos… con sus requisitos (p. ej. ser de una ciudad). */
export default async function ArtistEvents() {
  requireEventsEnabled();
  const s = await requireRole("artist");
  const [bundle, supabase] = await Promise.all([getMyOrg(s), createClient()]);
  if (!bundle) {
    return (
      <>
        <Banner icon="ticket" title="Tus" highlight="eventos" />
        <Notice tone="warn" title="Tu cuenta no pertenece a ninguna organización">Escríbenos y te añadimos al equipo.</Notice>
      </>
    );
  }
  const events = await fetchAll((from, to) =>
    // Con la clave de servicio: la dirección (venue) no se puede leer con la sesión del usuario (#429); el filtro por
    // la organización comprobada por getMyOrg hace de permiso.
    createAdminClient().from("events").select("id, title, kind, city, venue, starts_at, apply_by, spots, status, image_url, review_note").eq("org_id", bundle.org.id).order("starts_at", { ascending: false }).order("id").range(from, to),
  );
  const apps = await inChunks<{ event_id: string; status: string }>(events.map((e) => e.id), (ids) =>
    fetchAll<{ event_id: string; status: string }>((from, to) => supabase.from("event_applications").select("event_id, status").in("event_id", ids).in("status", ["pending", "accepted"]).order("id").range(from, to)).then((data) => ({ data, error: null })),
  );
  const count = (id: string, st: string) => apps.filter((a) => a.event_id === id && a.status === st).length;
  const now = new Date();
  const newBtn = <Link href="/app/artista/eventos/nuevo" className="btn-primary min-h-11">Nuevo evento</Link>;

  return (
    <>
      <Banner icon="ticket" title="Tus" highlight="eventos" subtitle="Invita a creadores a una grabación, un concierto o una experiencia con tu artista." action={newBtn} />
      <div className="mb-6"><Notice tone="info" title="Cómo funcionan">Creas el evento con el contenido que buscas, tu presupuesto y la ciudad, y Ritmya ve contigo cómo activarlo. Cuando lo publicamos, los creadores se apuntan y tú eliges a quién aceptar hasta llenar las plazas.</Notice></div>
      {events.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {events.map((e) => {
            const st = eventPhase(e, now);
            const pending = count(e.id, "pending");
            const accepted = count(e.id, "accepted");
            return (
              <Link key={e.id} href={`/app/artista/eventos/${e.id}`} className="group flex flex-col overflow-hidden rounded-xl border border-border bg-surface transition hover:border-brand/50">
                <CampaignCover image={e.image_url} video={null} className="aspect-[16/10]" rounded="rounded-none" lazy />
                <div className="flex flex-1 flex-col gap-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold group-hover:text-brand">{e.title}</p>
                      <p className="truncate text-xs text-muted">{eventKindLabel(e.kind)} · {e.city} · {formatEventDate(e.starts_at)}</p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.tone}`}>{st.label}</span>
                  </div>
                  <p className="text-xs text-foreground/80">
                    <strong className="text-foreground">{accepted}</strong> de {e.spots} plazas ocupadas · {spotsLeft(e.spots, accepted)} libres
                    {pending ? <> · <span className="text-warn">{pending} solicitud{pending > 1 ? "es" : ""} por responder</span></> : null}
                  </p>
                  {e.status === "draft" && e.review_note && <p className="text-xs text-warn"><Icon name="alert" size={12} className="inline" /> Ritmya te pide cambios</p>}
                </div>
              </Link>
            );
          })}
        </div>
      ) : (
        <EmptyState icon="ticket" title="Todavía no hay eventos" text="Crea el primero: una grabación, un concierto o cualquier experiencia a la que quieras invitar a creadores." action={newBtn} />
      )}
    </>
  );
}
