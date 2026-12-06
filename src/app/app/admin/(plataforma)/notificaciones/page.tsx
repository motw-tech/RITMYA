import { Card, Empty, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";
import { apnsConfig } from "@/lib/push/apns";
import { fcmConfig } from "@/lib/push/fcm";
import { audienceCounts, AUDIENCE_LABEL, type BroadcastAudience } from "@/lib/push/broadcast";
import { BroadcastForm } from "./BroadcastForm";

export const metadata = { title: "Notificaciones" };
export const dynamic = "force-dynamic";

type Sent = { audience?: BroadcastAudience; email?: string; title?: string; body?: string | null; users?: number; devices?: number; sent?: number };

const fmt = (iso: string) => new Date(iso).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Madrid" });

/**
 * Ajustes → Notificaciones (21/11/2026): notificación push a la app de iOS para el público que se elija, con aviso en
 * el panel opcional. Las automáticas (campaña nueva, propuestas, vídeos, cobros…) salen solas; esto es para lo demás.
 */
export default async function NotificationsPage() {
  const s = await requireRole("admin");
  const canSend = hasPermission(s.profile, "platform.manage");
  const admin = createAdminClient();
  const [counts, history] = await Promise.all([
    audienceCounts().catch((e) => {
      reportError("notificaciones: público", e);
      return null;
    }),
    admin.from("activity_log").select("id, created_at, details").eq("action", "push.broadcast").order("created_at", { ascending: false }).limit(20),
  ]);
  const configured = !!apnsConfig() || !!fcmConfig();
  return (
    <>
      <PageTitle
        title="Notificaciones"
        intro="Manda una notificación a la app (iOS y Android). Las de cada evento (campaña nueva, propuestas, contraofertas, vídeos, cobros…) ya salen solas: esto es para avisos generales o para una persona concreta. Solo llega a quien tiene la app con las notificaciones permitidas."
      />
      {!configured && (
        <Card className="mb-4 border-danger/40">
          <p className="text-sm text-danger">Faltan las claves de APNs (APNS_KEY_ID, APNS_PRIVATE_KEY…) y de FCM (FCM_SERVICE_ACCOUNT) en este entorno: no saldrá ningún push. Los avisos del panel sí se guardan.</p>
        </Card>
      )}
      <Card title="Nueva notificación">
        <BroadcastForm counts={counts} canSend={canSend} />
        {!canSend && <p className="help mt-3">Necesitas el permiso «Gestionar campañas, creadores y vinculaciones» para enviar.</p>}
      </Card>
      <Card title="Últimos envíos" className="mt-6">
        {history.data?.length ? (
          <ul className="divide-y divide-border text-sm">
            {history.data.map((h) => {
              const d = (h.details ?? {}) as Sent;
              return (
                <li key={h.id} className="py-2">
                  <span className="font-medium">{d.title}</span>
                  {d.body && <span className="block text-muted">{d.body}</span>}
                  <span className="block text-xs text-muted">
                    {fmt(h.created_at)} · {d.audience === "one" ? d.email : d.audience ? AUDIENCE_LABEL[d.audience] : ""} · {d.users ?? 0} persona(s) · push a {d.sent ?? 0} de {d.devices ?? 0} iPhone(s)
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty title="Aún no se ha enviado ninguna" />
        )}
      </Card>
    </>
  );
}
