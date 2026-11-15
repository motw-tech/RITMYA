import { Icon } from "@/components/app/icons";
import { VIDEO_STATUS, creatorNetCents, creatorShareCents } from "@/lib/economics";
import { formatMoney } from "@/lib/pricing";
import type { CampaignVideo } from "@/lib/database.types";
import { VideoSubmit } from "@/app/app/creador/(panel)/videos/VideoSubmit";
import { VideoProgress } from "@/app/app/creador/(panel)/videos/VideoProgress";
import { formatDateTimeEs } from "@/lib/dates";

/**
 * Notas que pone el sistema en org_comment (withdraw_application, campaigns_on_status, bajas de cuenta, caducidad y
 * anulaciones de Ritmya): no son del artista.
 */
const SYSTEM_NOTES = ["El creador dejó la campaña", "Campaña terminada", "Campaña cancelada", "Sustituido por una nueva versión", "El creador dio de baja su cuenta", "Aprobación caducada", "Anulado por Ritmya", "Enviado por Ritmya"];
const isSystemNote = (note: string) => SYSTEM_NOTES.some((p) => note.startsWith(p));

/**
 * Lista de los vídeos del creador en una campaña (#237): la usan la ficha de campaña y Mis vídeos. Si la campaña
 * sigue en marcha, los vídeos con cambios pedidos llevan su formulario de nueva versión. Tras enviar el enlace (o, en campañas antiguas, aprobar el borrador),
 * VideoProgress muestra el paso de publicación (pegar el enlace), la verificación, las views y el bonus (#291).
 */
export function VideoList({ videos, campaignId, userId, platform, canResubmit, showCaption = false, bonusDay = 30, startDate = null, publishBlock = null, fee = null }: { /** Sobreprecio y comisión de su propuesta: lo que le llega por vídeo (11/11/2026). */ fee?: { markupPct: number | null; feePct: number | null } | null; videos: CampaignVideo[]; campaignId: string; userId: string; platform: string; canResubmit: boolean; showCaption?: boolean; bonusDay?: number; startDate?: string | null; publishBlock?: string | null }) {
  if (!videos.length) return <p className="text-sm text-subtle">Aún no has subido ningún vídeo.</p>;
  return (
    <ul className="divide-y divide-border text-sm">
      {videos.map((v) => {
        const vs = VIDEO_STATUS[v.status] ?? { label: v.status, tone: "bg-foreground/[0.07] text-foreground/80" };
        return (
          <li key={v.id} className="flex flex-wrap items-center gap-3 py-2.5">
            <Icon name="videos" size={18} className="text-dim" />
            <div className="min-w-0 flex-1">
              <p className="truncate">{v.video_url ? <a href={v.video_url} target="_blank" rel="noreferrer noopener" className="text-brand hover:underline">{v.video_url}</a> : v.published_url ? <a href={v.published_url} target="_blank" rel="noreferrer noopener" className="text-brand hover:underline">{v.published_url}</a> : v.status === "approved" ? "Vídeo aceptado" : "Vídeo enviado para revisión"}</p>
              <p className="text-xs text-subtle">
                {formatDateTimeEs(v.created_at)}
                {showCaption && v.caption ? ` · «${v.caption}»` : ""}
                {v.org_comment ? ` · ${isSystemNote(v.org_comment) ? "Nota" : "Comentario del artista"}: ${v.org_comment}` : ""}
              </p>
            </div>
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${vs.tone}`}>{vs.label}</span>
            {v.status === "approved" && (
              <span className="text-right">
                {v.earning_id ? <span className="text-xs font-semibold text-ok">{formatMoney(creatorShareCents(v.price_cents, fee?.markupPct))}</span> : v.payment_pending_at ? <span className="text-xs text-warn">{formatMoney(creatorShareCents(v.price_cents, fee?.markupPct))} pendiente de pago</span> : <span className="text-xs text-subtle">{formatMoney(creatorShareCents(v.price_cents, fee?.markupPct))} al verificar la publicación</span>}
                {/* Como en el resto del panel (11/11/2026): su precio y, debajo en pequeño, lo que le llega. */}
                {fee?.feePct ? <span className="block text-[11px] text-subtle">Recibirás {formatMoney(creatorNetCents(v.price_cents, fee.markupPct, fee.feePct))}</span> : null}
              </span>
            )}
            {v.status === "changes_requested" && canResubmit && <VideoSubmit campaignId={campaignId} userId={userId} platform={platform} resubmitOf={v.id} compact />}
            <VideoProgress v={v} bonusDay={bonusDay} startDate={startDate} publishBlock={publishBlock} />
          </li>
        );
      })}
    </ul>
  );
}
