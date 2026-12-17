import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { must } from "@/lib/must";
import { CREATOR_NOTICES_LIMIT, unreadCreatorNotices } from "@/lib/creator-notices";
import { MarkRead } from "./MarkRead";
import { AppNotices } from "./AppNotices";
import { Notice } from "@/components/app/creator/ui";
import { DemographicsNotice } from "@/components/app/creator/DemographicsNotice";
import { createClient } from "@/lib/supabase/server";
import { getMyCreator } from "@/lib/creators";
import { recentStrikes } from "@/lib/creator/rules";
import { missingDemographics } from "@/lib/creator/demographics";
import { isRejectedFinal } from "@/lib/creator/server";
import { isAppRequest } from "@/lib/in-app";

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
  // Sin leer fuera de los 100 de la pantalla (LOG-08): también se marcan al abrir.
  const unread = fresh.length > 0 || s.viewingAs || !items?.length ? fresh.length : await unreadCreatorNotices(s.userId);
  // Web y app (diseño del 19/11/2026; web desde el 26/11/2026): Pendientes y Recientes. Como no hay
  // Inicio, aquí van también los avisos de cuenta (penalizaciones, datos que faltan).
  const supabase = await createClient();
  const [bundle, { data: strikes }, inApp] = await Promise.all([getMyCreator(s.userId), supabase.from("creator_strikes").select("*").eq("creator_id", s.userId).order("created_at", { ascending: false }), isAppRequest()]);
  const recent = recentStrikes(strikes ?? []);
  const creator = bundle?.creator;
  return (
    <>
      {!s.viewingAs && unread > 0 && items?.length ? <MarkRead until={items[0].created_at} /> : null}
      <AppNotices
        userId={s.userId}
        items={items ?? []}
        readOnly={!!s.viewingAs}
        review={{ status: creator?.review_status ?? null, note: creator?.review_note ?? null, rejectedFinal: isRejectedFinal(creator) }}
        top={
          <>
            {recent.length > 0 && (
              <div className="mb-5">
                <Notice tone={recent.length >= 3 ? "danger" : "warn"} title={`Tienes ${recent.length} aviso${recent.length > 1 ? "s" : ""} en los últimos 90 días (con 3 revisamos tu cuenta)`} action={<Link href={inApp ? "/app/creador/cuenta/perfil#avisos" : "/app/creador/cuenta#avisos"} className="btn-secondary text-xs">Ver avisos</Link>}>
                  Último: {recent[0].reason}
                </Notice>
              </div>
            )}
            {creator && missingDemographics(creator) && !s.viewingAs && <div className="mb-5"><DemographicsNotice href={inApp ? "/app/creador/cuenta/perfil#datos" : undefined} /></div>}
          </>
        }
      />
    </>
  );
}
