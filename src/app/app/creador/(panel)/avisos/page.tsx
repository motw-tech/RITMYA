import Link from "next/link";
import { Banner, EmptyState, Panel } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { formatDateTimeEs } from "@/lib/dates";
import { createAdminClient } from "@/lib/supabase/admin";
import { must } from "@/lib/must";
import { CREATOR_NOTICES_LIMIT } from "@/lib/creator-notices";
import { MarkRead } from "./MarkRead";

export const metadata = { title: "Avisos" };

/**
 * Avisos del creador (19/11/2026): lo mismo que le llega por email (propuestas, contraofertas, vídeos, campañas,
 * eventos y la revisión de su perfil), dentro de la app. Al abrirlos quedan leídos (MarkRead), como en el artista.
 */
export default async function CreatorNotifications() {
  const s = await requireRole("creator");
  // Una lectura que falla lanza (must): no puede pasar por «sin avisos».
  const items = must(await createAdminClient().from("creator_notifications").select("*").eq("creator_id", s.userId).order("created_at", { ascending: false }).limit(CREATOR_NOTICES_LIMIT), "avisos");
  const fresh = (items ?? []).filter((n) => !n.read_at).map((n) => n.id);
  return (
    <>
      <Banner icon="bell" title="Avisos" highlight={fresh.length ? `${fresh.length} sin leer` : undefined} subtitle="Lo que pasa con tus propuestas, tus vídeos, tus campañas y tu perfil." />
      {!s.viewingAs && fresh.length > 0 && <MarkRead ids={fresh} />}
      <Panel>
        {items?.length ? (
          <ul className="divide-y divide-border text-sm">
            {items.map((n) => {
              const isNew = !n.read_at;
              const body = (
                <>
                  <p className={`font-medium ${isNew ? "text-foreground" : "text-foreground/80"}`}>{isNew && <span className="mr-2 inline-block h-2 w-2 rounded-full bg-brand align-middle" aria-hidden="true" />}{isNew && <span className="sr-only">Nuevo: </span>}{n.title}</p>
                  {n.body && <p className="mt-0.5 text-xs text-muted">{n.body}</p>}
                  <p className="mt-0.5 text-[11px] text-muted">{formatDateTimeEs(n.created_at)}</p>
                </>
              );
              return <li key={n.id}>{n.href?.startsWith("/app/creador") ? <Link href={n.href} className="block min-h-11 py-3 hover:text-brand">{body}</Link> : <div className="py-3">{body}</div>}</li>;
            })}
          </ul>
        ) : (
          <EmptyState icon="bell" title="Sin avisos todavía" text="Aquí verás cuando un artista acepte tu propuesta o te haga una contraoferta, cuando revisen tus vídeos y las novedades de tus campañas." />
        )}
      </Panel>
    </>
  );
}
