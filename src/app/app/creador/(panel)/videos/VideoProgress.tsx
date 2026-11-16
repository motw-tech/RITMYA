import { BONUS_STATUS, bonusProgress, daysToBonus, type BonusStatus } from "@/lib/bonus";
import { PUBLICATION_STATUS, type PublicationStatus } from "@/lib/publication";
import { formatMoney, formatNumber } from "@/lib/pricing";
import { PublicationStep } from "./PublicationStep";
import type { CampaignVideo } from "@/lib/database.types";
import { formatDateEs, formatDateTimeEs, madridYmd } from "@/lib/dates";
import { PUBLISH_GRACE_DAYS, publishCutoff } from "@/lib/creator/rules";

/**
 * Después de aprobar el borrador (#291): plazo y enlace de la publicación, verificación, views (#146) y bonus en
 * juego (#289). Para «Mis vídeos» del creador.
 */
/** `startDate`: inicio de la campaña; si aún no ha llegado, se avisa de que no se publique antes (el plazo ya cuenta desde ahí). */
/** `publishBlock`: por qué no puede pegar el enlace ahora (su perfil no está aprobado); en lugar del formulario. */
export function VideoProgress({ v, bonusDay, startDate = null, publishBlock = null }: { v: CampaignVideo; bonusDay: number; startDate?: string | null; publishBlock?: string | null }) {
  if (v.status !== "approved") return null;
  const ps = (v.publication_status ?? "pending") as PublicationStatus;
  const st = PUBLICATION_STATUS[ps];
  const late = !!v.publish_deadline_at && new Date(v.publish_deadline_at) < new Date();
  const notYet = !!startDate && startDate > madridYmd(new Date());
  const bonus = v.bonus_status as BonusStatus | null;
  const days = daysToBonus(v.published_at, bonusDay);
  return (
    <div className="w-full rounded-lg bg-foreground/[0.03] px-3 py-2 text-xs text-muted">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.tone}`}>{st.label}</span>
        {(ps === "pending" || ps === "failed") && v.publish_deadline_at && (
          <span className={late ? "font-semibold text-danger" : ""}>
            {/* Solo se anula lo que aún no está pagado ni con el pago pendiente (misma regla que expire_unpublished_approvals). */}
            {late
              ? !v.earning_id && !v.payment_pending_at
                ? `⚠ El plazo para publicar terminó el ${formatDateTimeEs(v.publish_deadline_at)}. Si no lo publicas antes del ${formatDateTimeEs(publishCutoff(v.publish_deadline_at).toISOString())} (${PUBLISH_GRACE_DAYS} días después), se anula y no se paga.`
                : `⚠ El plazo para publicar terminó el ${formatDateTimeEs(v.publish_deadline_at)}. Publícalo cuanto antes.`
              : `Publícalo antes del ${formatDateTimeEs(v.publish_deadline_at)}`}
          </span>
        )}
        {(ps === "pending" || ps === "failed") && notYet && startDate && <span className="font-semibold text-warn">No lo publiques antes del {formatDateEs(startDate)}, cuando empieza la campaña.</span>}
        {ps === "submitted" && <span>Estamos comprobando que es público, de tu cuenta vinculada y con el sound, los hashtags y las menciones de la campaña.</span>}
        {v.published_url && ps !== "pending" && <a href={v.published_url} target="_blank" rel="noreferrer" className="text-brand hover:underline">ver publicación</a>}
        {v.views != null && (ps === "verified" || ps === "removed") && (
          <span className="ml-auto font-semibold text-foreground">{formatNumber(v.views)} views{v.views_measured_at ? <span className="font-normal text-muted"> · medido {formatDateEs(v.views_measured_at)}</span> : null}</span>
        )}
      </div>
      {ps === "failed" && v.verification_note && <p className="mt-1 text-danger">{v.verification_note}</p>}
      {v.payment_pending_at && !v.earning_id && <p className="mt-1 text-warn">Publicación verificada. El pago está pendiente: la organización tiene que añadir saldo y te llegará en cuanto lo haga.</p>}
      {(ps === "pending" || ps === "failed") && (
        <>
          {ps === "pending" && <p className="mt-1">Publícalo en tu red (con el sound, los hashtags y las menciones de la campaña) y pega aquí el enlace.</p>}
          {publishBlock ? <p className="mt-1 text-warn">{publishBlock}</p> : <PublicationStep videoId={v.id} retry={ps === "failed"} />}
        </>
      )}
      {bonus && v.bonus_target_views ? (
        <div className="mt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={BONUS_STATUS[bonus].tone}>
              {BONUS_STATUS[bonus].label}
              {bonus === "reserved" || bonus === "pending" || bonus === "granted" ? ` · ${formatMoney(v.bonus_reserved_cents)}` : ""}
            </span>
            <span>
              Objetivo: {formatNumber(v.bonus_target_views)} views a los {bonusDay} días
              {(bonus === "reserved" || bonus === "pending") && days != null ? ` · faltan ${days} día${days !== 1 ? "s" : ""}` : ""}
            </span>
          </div>
          {(bonus === "reserved" || bonus === "pending") && (
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-foreground/[0.07]">
              <div className="h-full rounded-full bg-brand" style={{ width: `${Math.round(bonusProgress(v.views, v.bonus_target_views) * 100)}%` }} />
            </div>
          )}
          {v.bonus_note && (bonus === "missed" || bonus === "void") && <p className="mt-1 text-muted">{v.bonus_note}</p>}
        </div>
      ) : null}
    </div>
  );
}
