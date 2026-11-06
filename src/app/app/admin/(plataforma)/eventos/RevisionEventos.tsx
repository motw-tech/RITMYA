import Link from "next/link";
import { Card } from "@/components/app/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDateTimeEs } from "@/lib/dates";
import { eventKindLabel, formatEventDate } from "@/lib/events";
import { must } from "@/lib/must";
import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { EventReviewButtons } from "./EventAdminButtons";

const LIMIT = 30;

/**
 * Bandeja del admin: eventos que las organizaciones envían a revisión (#422). Mismo filtro que el contador del menú
 * (eventsInReviewCount: en revisión y sin nota de cambios pedidos), así el número y las filas coinciden. No ocupa nada
 * si no hay ninguno.
 */
export async function EventReviewInbox() {
  // Sin «Gestionar campañas…» se ve la lista, pero no los botones (publishEvent tampoco lo permite).
  const { profile } = await requireRole("admin");
  const canManage = hasPermission(profile, "platform.manage");
  const admin = createAdminClient();
  const res = await admin
    .from("events")
    .select("id, title, kind, org_id, city, starts_at, submitted_at", { count: "exact" })
    .eq("status", "pending_review")
    .is("review_note", null)
    .order("submitted_at", { ascending: true })
    .limit(LIMIT);
  const events = must(res, "eventos en revisión") ?? [];
  if (!events.length) return null;
  const orgsRes = await admin.from("organizations").select("id, name").in("id", [...new Set(events.map((e) => e.org_id))]);
  const orgName = new Map((must(orgsRes, "organizaciones") ?? []).map((o) => [o.id, o.name]));
  const total = res.count ?? events.length;
  return (
    <Card title={`Eventos para revisar y publicar (${total})`} className="mb-6">
      <ul className="divide-y divide-border text-sm">
        {events.map((e) => (
          <li key={e.id} className="flex flex-wrap items-center gap-3 py-2.5">
            <div className="min-w-0 flex-1">
              <Link href={`/app/admin/eventos/${e.id}`} className="font-semibold hover:text-brand">{e.title}</Link>
              <p className="text-xs text-muted">
                {orgName.get(e.org_id) ?? "Organización"} · {eventKindLabel(e.kind)} · {e.city} · {formatEventDate(e.starts_at)}
                {e.submitted_at ? ` · enviado ${formatDateTimeEs(e.submitted_at)}` : ""}
              </p>
            </div>
            {canManage && <EventReviewButtons id={e.id} />}
          </li>
        ))}
      </ul>
      {total > events.length && (
        <Link href="/app/admin/eventos?estado=pending_review" className="btn-ghost mt-2 text-xs">
          Se muestran {events.length} de {total} · ver todos →
        </Link>
      )}
    </Card>
  );
}
