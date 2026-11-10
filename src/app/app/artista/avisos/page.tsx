import Link from "next/link";
import { Banner, EmptyState, Notice, Panel } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getMyOrg, ORG_NOTICES_LIMIT } from "@/lib/orgs";
import { formatDateTimeEs } from "@/lib/dates";
import { createAdminClient } from "@/lib/supabase/admin";
import { must } from "@/lib/must";
import { MarkRead } from "./MarkRead";

/** Avisos del equipo en el panel (#246): lo mismo que llega por email y lo que hace Ritmya o el resto del equipo. */
export default async function ArtistNotifications() {
  const s = await requireRole("artist");
  const bundle = await getMyOrg(s);
  if (!bundle) {
    return (
      <>
        <Banner icon="bell" title="Avisos" />
        <Notice tone="warn" title="Tu cuenta no pertenece a ninguna organización">Escríbenos y te añadimos al equipo.</Notice>
      </>
    );
  }
  const admin = createAdminClient();
  // Una lectura que falla lanza (must): no puede pasar por «sin avisos» ni marcarlos todos como nuevos.
  const items = must(await admin.from("org_notifications").select("*").eq("org_id", bundle.org.id).or(`user_id.is.null,user_id.eq.${s.userId}`).order("created_at", { ascending: false }).limit(ORG_NOTICES_LIMIT), "avisos");
  const reads = items?.length ? must(await admin.from("org_notification_reads").select("notification_id").eq("user_id", s.userId).in("notification_id", items.map((n) => n.id)), "avisos leídos") : [];
  const seen = new Set((reads ?? []).map((r) => r.notification_id));
  const unread = (items ?? []).filter((n) => !seen.has(n.id)).length;
  // Al abrir Avisos, los mostrados quedan leídos (MarkRead: siguen marcados como «Nuevo» en esta visita y el contador
  // del menú baja en el acto), así que no hace falta «Marcar todo como leído».
  const fresh = (items ?? []).filter((n) => !seen.has(n.id)).map((n) => n.id);
  return (
    <>
      <Banner icon="bell" title="Avisos" highlight={unread ? `${unread} sin leer` : undefined} subtitle={`Lo que ha pasado en ${bundle.org.name}: propuestas, vídeos, cargos, decisiones de tu equipo y de Ritmya.`} />
      {!s.viewingAs && fresh.length > 0 && <MarkRead ids={fresh} />}
      <Panel>
        {items?.length ? (
          <ul className="divide-y divide-border text-sm">
            {items.map((n) => {
              const isNew = !seen.has(n.id);
              const body = (
                <>
                  <p className={`font-medium ${isNew ? "text-foreground" : "text-foreground/80"}`}>{isNew && <span className="mr-2 inline-block h-2 w-2 rounded-full bg-brand align-middle" aria-hidden="true" />}{isNew && <span className="sr-only">Nuevo: </span>}{n.title}</p>
                  {n.body && <p className="mt-0.5 text-xs text-muted">{n.body}</p>}
                  <p className="mt-0.5 text-[11px] text-muted">{formatDateTimeEs(n.created_at)}</p>
                </>
              );
              return <li key={n.id}>{n.href?.startsWith("/app/artista") ? <Link href={n.href} className="block min-h-11 py-3 hover:text-brand">{body}</Link> : <div className="py-3">{body}</div>}</li>;
            })}
          </ul>
        ) : (
          <EmptyState icon="bell" title="Sin avisos todavía" text="Aquí verás cada propuesta, vídeo, cargo a tu saldo y decisión sobre tus campañas." />
        )}
      </Panel>
    </>
  );
}
