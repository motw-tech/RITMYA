import { BONUS_STATUS, type BonusStatus } from "@/lib/bonus";
import { CHECK_LABEL, PUBLICATION_STATUS, type CheckKey, type PublicationStatus } from "@/lib/publication";
import { PLATFORM_LABEL, type VideoPlatform } from "@/lib/video-links";
import { formatMoney, formatNumber } from "@/lib/pricing";
import { toOrgGross } from "@/lib/economics";
import type { CampaignVideo } from "@/lib/database.types";
import { PublicationControls } from "./PublicationControls";
import { AuthorMismatchClear } from "./AuthorMismatchClear";
import { formatDateEs, formatDateTimeEs } from "@/lib/dates";

const CHECK_ICON: Record<string, string> = { ok: "✓", fail: "✗", unknown: "?", "n/a": "–" };

/**
 * Publicación de un vídeo con el borrador aprobado (#291) para el artista y el admin: plazo, enlace, resultado de
 * la verificación (y revisión manual), views a 7 y 30 días (#146) y bonus (#289). Un vídeo anulado solo enseña
 * «Anulado» y, si llegó a verificarse, su publicación: sin plazo ni bonus en juego (#351). `showStatus = false`
 * cuando la fila ya enseña la etapa (videoStage), para no repetir la misma etiqueta.
 */
/** `canMoney` (admin): sin «Mover dinero», los controles que pagan o deciden el bonus se explican en vez de ofrecerse. */
/** `servicePct` (organización): sus importes en bruto, con su % de servicio dentro (reunión del 06/11/2026). */
export function PublicationPanel({ v, by, light = false, showStatus = true, readOnly = false, canMoney = true, canReview = true, servicePct }: { v: CampaignVideo; by: "org" | "admin"; light?: boolean; showStatus?: boolean; readOnly?: boolean; canMoney?: boolean; canReview?: boolean; servicePct?: number }) {
  if (v.status !== "approved" && v.status !== "cancelled") return null;
  const ps = (v.publication_status ?? "pending") as PublicationStatus;
  if (v.status === "cancelled") {
    const pub = ps === "verified" && v.published_url;
    return (
      <div className={`mt-2 rounded-lg px-3 py-2 text-xs ${light ? "border border-border bg-background text-muted" : "bg-foreground/[0.03] text-muted"}`}>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${light ? "bg-border text-muted" : "bg-foreground/[0.07] text-muted"}`}>Anulado</span>
          {pub && (
            <a href={v.published_url!} target="_blank" rel="noreferrer" className="text-brand hover:underline">
              Ver en {v.platform && v.platform !== "facebook" ? PLATFORM_LABEL[v.platform as VideoPlatform] : "la red"}
            </a>
          )}
          {pub && v.published_at && <span>publicado el {formatDateEs(v.published_at)}</span>}
          {pub && v.views != null && <span className="ml-auto">{formatNumber(v.views)} views</span>}
        </div>
      </div>
    );
  }
  const st = PUBLICATION_STATUS[ps];
  const muted = light ? "text-muted" : "text-muted";
  const strong = light ? "font-semibold" : "font-semibold text-foreground";
  const checks = (v.verification && typeof v.verification === "object" && !Array.isArray(v.verification) ? v.verification : {}) as Record<string, unknown>;
  const checkKeys = (Object.keys(CHECK_LABEL) as CheckKey[]).filter((k) => typeof checks[k] === "string");
  const late = (ps === "pending" || ps === "failed") && !!v.publish_deadline_at && new Date(v.publish_deadline_at) < new Date();
  const bonus = v.bonus_status as BonusStatus | null;
  return (
    <div className={`mt-2 rounded-lg px-3 py-2 text-xs ${light ? "border border-border bg-background" : "bg-foreground/[0.03]"} ${muted}`}>
      <div className="flex flex-wrap items-center gap-2">
        {showStatus && <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${light ? st.light : st.tone}`}>{st.label}</span>}
        {(ps === "pending" || ps === "failed") && v.publish_deadline_at && <span className={late ? "font-semibold text-danger" : ""}>{late ? "Fuera de plazo para publicar desde el " : "Plazo para publicar: "}{formatDateTimeEs(v.publish_deadline_at)}</span>}
        {v.published_url && (
          <a href={v.published_url} target="_blank" rel="noreferrer" className="text-brand hover:underline">
            Ver en {v.platform && v.platform !== "facebook" ? PLATFORM_LABEL[v.platform as VideoPlatform] : "la red"}
          </a>
        )}
        {v.published_at && ps === "verified" && <span>publicado el {formatDateEs(v.published_at)}</span>}
        {v.views != null && (
          <span className="ml-auto">
            <strong className={strong}>{formatNumber(v.views)} views</strong>
            {v.views_7d != null ? ` · ${formatNumber(v.views_7d)} a 7 días` : ""}
            {v.views_30d != null ? ` · ${formatNumber(v.views_30d)} a 30 días` : ""}
          </span>
        )}
      </div>
      {checkKeys.length > 0 && (ps === "submitted" || ps === "failed") && (
        <p className="mt-1">
          {checkKeys.map((k) => `${CHECK_ICON[String(checks[k])] ?? "?"} ${CHECK_LABEL[k]}`).join(" · ")}
        </p>
      )}
      {v.verification_note && (ps === "submitted" || ps === "failed") && <p className={`mt-1 ${ps === "failed" ? "text-danger" : ""}`}>{v.verification_note}</p>}
      {by === "admin" && v.author_mismatch_at && (
        <div className="mt-1">
          <p className="font-semibold text-warn">Publicado desde otra cuenta (marcado el {formatDateEs(v.author_mismatch_at)}): su dinero está retenido.</p>
          {!readOnly && canMoney && <AuthorMismatchClear videoId={v.id} />}
        </div>
      )}
      {v.payment_pending_at && !v.earning_id && (
        <p className="mt-1 font-semibold text-warn">Pago al creador pendiente de saldo desde el {formatDateEs(v.payment_pending_at)}: se hará en cuanto la organización tenga saldo.</p>
      )}
      {bonus && v.bonus_target_views ? (
        <p className="mt-1">
          <span className={BONUS_STATUS[bonus].tone}>{BONUS_STATUS[bonus].label}</span>
          {bonus === "reserved" || bonus === "pending" || bonus === "granted" ? ` · ${formatMoney(by === "org" ? toOrgGross(v.bonus_reserved_cents, servicePct) : v.bonus_reserved_cents)}${bonus === "reserved" ? " reservados del presupuesto" : ""}` : ""} · objetivo {formatNumber(v.bonus_target_views)} views
          {v.bonus_note && (bonus === "missed" || bonus === "void") ? ` · ${v.bonus_note}` : ""}
        </p>
      ) : null}
      {v.status === "approved" && !readOnly && (
        <PublicationControls videoId={v.id} by={by} canDecide={(ps === "submitted" || ps === "failed") && !!v.published_url} canRecheck={ps === "submitted"} canMeasure={ps === "verified"} canRestore={ps === "removed"} url={v.published_url} status={ps === "submitted" || ps === "failed" ? ps : null} canMoney={canMoney} canReview={canReview} />
      )}
    </div>
  );
}
