import Link from "next/link";
import { Banner, EmptyState, Notice } from "@/components/app/creator/ui";
import { CampaignCover } from "@/components/app/creator/CampaignCover";
import { requireRole } from "@/lib/auth";
import { requireEventsEnabled } from "@/lib/event-flow";
import { getMyCreator } from "@/lib/creators";
import { isRejectedFinal, SUSPENDED_TEXT } from "@/lib/creator/server";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/paginate";
import { acceptedByEvent } from "@/lib/event-flow";
import { EVENT_APPLICATION_STATUS, eventKindLabel, eventOpenForApplications, creatorEventPhase, formatEventDate, spotsLeft } from "@/lib/events";
import type { EventApplication, EventRow } from "@/lib/database.types";

export const metadata = { title: "Eventos" };

type Card = Pick<EventRow, "id" | "title" | "kind" | "city" | "starts_at" | "apply_by" | "spots" | "status" | "image_url">;

/**
 * Eventos y conciertos: los suyos (solicitud pendiente o aceptada), los abiertos con plazas y, aparte, los anteriores
 * en los que se apuntó. Solo creadores aprobados y activos (la RLS no enseña eventos a los demás).
 */
export default async function CreatorEvents() {
  requireEventsEnabled();
  const s = await requireRole("creator");
  const [bundle, supabase] = await Promise.all([getMyCreator(s.userId), createClient()]);
  const review = bundle?.creator.review_status;
  const canSee = review === "approved" && s.profile.status === "active";
  const [events, apps] = canSee
    ? await Promise.all([
        fetchAll<Card>((from, to) => supabase.from("events").select("id, title, kind, city, starts_at, apply_by, spots, status, image_url").order("starts_at").order("id").range(from, to)),
        fetchAll<EventApplication>((from, to) => supabase.from("event_applications").select("*").eq("creator_id", s.userId).order("id").range(from, to)),
      ])
    : [[] as Card[], [] as EventApplication[]];
  const taken = await acceptedByEvent(events.map((e) => e.id));
  const now = new Date();
  const appOf = (id: string) => apps.find((a) => a.event_id === id) ?? null;
  const upcoming = (e: Card) => e.status === "published" && new Date(e.starts_at) > now;
  const mine = events.filter((e) => upcoming(e) && ["pending", "accepted"].includes(appOf(e.id)?.status ?? ""));
  const open = events.filter((e) => !mine.includes(e) && !eventOpenForApplications(e, taken.get(e.id) ?? 0, now) && appOf(e.id)?.status !== "rejected");
  const past = events.filter((e) => !mine.includes(e) && !open.includes(e) && appOf(e.id)).reverse();

  const card = (e: Card) => {
    const app = appOf(e.id);
    const st = app && upcoming(e) ? EVENT_APPLICATION_STATUS[app.status] : creatorEventPhase(e, now);
    const left = spotsLeft(e.spots, taken.get(e.id) ?? 0);
    return (
      <Link key={e.id} href={`/app/creador/eventos/${e.id}`} className="group flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-surface transition hover:border-brand/50 focus-visible:outline-2 focus-visible:outline-brand">
        <CampaignCover image={e.image_url} video={null} className="aspect-[16/10]" rounded="rounded-none" lazy />
        <div className="flex flex-1 flex-col gap-2 p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate font-semibold group-hover:text-brand">{e.title}</p>
              <p className="truncate text-xs text-subtle">{eventKindLabel(e.kind)} · {e.city}</p>
            </div>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.tone}`}>{st.label}</span>
          </div>
          <p className="text-xs text-subtle">{formatEventDate(e.starts_at)}</p>
          <div className="mt-auto flex items-center justify-between gap-2 pt-1 text-xs text-subtle">
            <span>{e.status === "published" ? `${left} plaza${left === 1 ? "" : "s"} libre${left === 1 ? "" : "s"}` : `${e.spots} plazas`}</span>
            <span className="btn-secondary px-3 py-1 text-xs">Ver</span>
          </div>
        </div>
      </Link>
    );
  };

  return (
    <>
      <Banner icon="ticket" title="Eventos y" highlight="conciertos" subtitle="Grabaciones, conciertos y experiencias con artistas." />
      <div className="mb-6"><Notice tone="info" title="Cómo funcionan">Mira los requisitos de cada evento (por ejemplo, la ciudad) y apúntate. Te apuntas, la organización elige a quién acepta hasta llenar las plazas y te avisamos por email.</Notice></div>
      {review === "suspended" || s.profile.status !== "active" ? (
        <Notice tone="danger" title="Tu perfil está suspendido">{SUSPENDED_TEXT}</Notice>
      ) : isRejectedFinal(bundle?.creator) ? (
        <Notice tone="danger" title="Tu perfil no ha sido aprobado">Los eventos son solo para creadores aprobados. Si crees que es un error, escríbenos desde Ayuda.</Notice>
      ) : review !== "approved" ? (
        <Notice tone="warn" title="Tu perfil aún no está aprobado">Los eventos son solo para creadores aprobados. En cuanto aprobemos tu perfil podrás verlos y apuntarte.</Notice>
      ) : (
        <>
          {mine.length > 0 && (
            <section className="mb-8" aria-labelledby="tus-eventos">
              <h2 id="tus-eventos" className="mb-3 text-sm font-bold uppercase tracking-wide">Tus eventos</h2>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{mine.map(card)}</div>
            </section>
          )}
          <section aria-labelledby="abiertos">
            <h2 id="abiertos" className={mine.length || past.length ? "mb-3 text-sm font-bold uppercase tracking-wide" : "sr-only"}>Abiertos</h2>
            {open.length ? (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{open.map(card)}</div>
            ) : mine.length || past.length ? (
              <p className="text-sm text-subtle">No hay más eventos abiertos ahora mismo.</p>
            ) : (
              <EmptyState icon="ticket" title="Todavía no hay eventos abiertos" text="Cuando un artista o sello publique una grabación, un concierto o una experiencia, aparecerá aquí." />
            )}
          </section>
          {past.length > 0 && (
            <section className="mt-8" aria-labelledby="anteriores">
              <h2 id="anteriores" className="mb-3 text-sm font-bold uppercase tracking-wide">Anteriores</h2>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{past.map(card)}</div>
            </section>
          )}
        </>
      )}
    </>
  );
}
