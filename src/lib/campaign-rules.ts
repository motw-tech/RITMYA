/**
 * Reglas de estado de campañas, propuestas y vídeos para el panel de la organización (puras, sin servidor).
 * Las funciones SQL (accept_application, approve_video, decide_video, close_campaign, set_campaign_pause…)
 * son la fuente de verdad; esto sirve para enseñar u ocultar acciones y para validar antes de llamarlas,
 * con los mismos criterios. Cada regla devuelve null si se puede, o el motivo en español si no.
 */
import { formatMoney } from "@/lib/pricing";
import type { ApplicationStatus, CampaignStatus, MemberRole, VideoStatus } from "@/lib/database.types";
import { todayMadrid } from "@/lib/creator/rules";
import { durationProblem } from "@/lib/campaign-form";

type No = string | null;

/* ---------- Campaña ---------- */

/**
 * La campaña admite negociar y aceptar creadores (#137). Con `endDate` y `today` (YYYY-MM-DD, hora de Madrid), una
 * fecha de fin ya pasada también la cierra (como accept_application, aunque la tarea diaria aún no la haya terminado).
 */
export function campaignOpenForCreators(status: CampaignStatus, endDate?: string | null, today?: string): No {
  if (status === "approved" || status === "active") {
    if (endDate && today && endDate < today) return `La campaña terminó el ${endDate.split("-").reverse().join("/")}: ya no entran creadores.`;
    return null;
  }
  if (status === "paused") return "La campaña está pausada: reanúdala para negociar o aceptar creadores.";
  if (status === "pending_review" || status === "pending_approval" || status === "draft") return "La campaña aún no está publicada.";
  return "La campaña está cerrada.";
}

/** Aprobar la campaña que ha preparado Ritmya: solo desde «Esperando aprobación» (#46). */
export function canApproveCampaign(status: CampaignStatus): No {
  return status === "pending_approval" ? null : "Esta campaña no está pendiente de tu aprobación.";
}

/**
 * Cómo puede editar la organización (#144): antes de publicarse, directamente (vuelve a revisión de Ritmya);
 * publicada, con una propuesta de cambios que Ritmya aprueba; cerrada, nada.
 */
export function campaignEditMode(status: CampaignStatus): "direct" | "request" | null {
  if (status === "pending_review" || status === "pending_approval") return "direct";
  if (status === "approved" || status === "active" || status === "paused") return "request";
  return null;
}

export function canPause(status: CampaignStatus): No {
  return status === "approved" || status === "active" ? null : "Solo se puede pausar una campaña aprobada o en marcha.";
}

/** La organización solo reanuda las pausas que hizo ella (#145). */
export function canResume(status: CampaignStatus, pausedBy: string | null, by: "org" | "admin" = "org"): No {
  if (status !== "paused") return "La campaña no está pausada.";
  if (by === "org" && pausedBy !== "org") return "Esta campaña la ha pausado Ritmya: habla con nosotros para reanudarla.";
  return null;
}

export function canCancelCampaign(status: CampaignStatus, pendingVideos: number): No {
  if (status === "finished" || status === "cancelled") return "La campaña ya está cerrada.";
  if (status === "draft") return "Campaña no encontrada.";
  if (pendingVideos > 0) return `Hay ${pendingVideos} vídeo${pendingVideos > 1 ? "s" : ""} en revisión: apruébalos o recházalos antes de cancelar.`;
  return null;
}

export function canExtendBudget(status: CampaignStatus, budgetCents: number | null): No {
  if (budgetCents == null) return "Esta campaña no tiene presupuesto: el único límite es tu saldo.";
  if (status === "approved" || status === "active" || status === "paused") return null;
  if (status === "pending_review" || status === "pending_approval") return "Antes de publicarse, cambia el presupuesto editando la campaña.";
  return "La campaña está cerrada.";
}

/* ---------- Propuestas ---------- */

/** Aceptar: solo propuestas «enviadas» (una contraoferta solo la acepta el creador) y con la campaña abierta (#44, #137). */
export function canAcceptProposal(app: ApplicationStatus, campaign: CampaignStatus, endDate?: string | null, today?: string): No {
  if (app === "countered") return "Esperando la respuesta del creador a tu contraoferta: solo él puede aceptarla.";
  if (app === "accepted") return "Ya está dentro.";
  if (app !== "requested") return "Esta propuesta está cerrada.";
  return campaignOpenForCreators(campaign, endDate, today);
}

/** Contraofertar: con la campaña abierta y sin terminar (fecha de fin en hora de Madrid, como accept_application). */
export function canCounterProposal(app: ApplicationStatus, campaign: CampaignStatus, endDate?: string | null, today?: string): No {
  if (app !== "requested" && app !== "countered") return app === "accepted" ? "Ya está dentro." : "Esta propuesta está cerrada.";
  return campaignOpenForCreators(campaign, endDate, today);
}

/** Rechazar: solo propuestas abiertas; a un creador dentro se le da de baja con motivo (#45). */
export function canRejectProposal(app: ApplicationStatus): No {
  if (app === "requested" || app === "countered") return null;
  if (app === "accepted") return "Ya está dentro: para sacarlo de la campaña usa «Dar de baja».";
  return "Esta propuesta está cerrada.";
}

/** Aceptar exige que en la bolsa libre quepa un vídeo a ese precio (igual que accept_application). */
export function acceptBudgetProblem(freeCents: number | null, priceCents: number | null): No {
  if (freeCents == null || priceCents == null) return null;
  return priceCents > freeCents ? "No cabe en el presupuesto libre: amplía el presupuesto (o pídeselo al responsable) o haz una contraoferta más baja." : null;
}

/**
 * Validación de una contraoferta (#151): distinta de lo pedido y dentro de la bolsa libre. Con céntimos (fase 8: el
 * formulario y la acción ya los admiten; la regla de euros enteros los rechazaba siempre, auditoría post-Joan).
 */
export function counterOfferProblem(counterCents: number, proposedCents: number | null, freeCents: number | null): No {
  if (!Number.isInteger(counterCents) || counterCents < 100) return "Indica la contraoferta en euros (mínimo 1 €).";
  if (proposedCents != null && counterCents === proposedCents) return "Es lo mismo que pide: acéptala en lugar de contraofertar.";
  // Sin suelo en el mínimo del creador (22/11/2026): desde 1 €, como su propuesta.
  if (freeCents != null && counterCents > freeCents) return "Con lo que queda libre en el presupuesto no cabría ni un vídeo a ese precio. Amplía el presupuesto (o pídeselo al responsable) o baja la contraoferta.";
  return null;
}

/** Cuántos vídeos caben con lo libre a un precio (null si la campaña no tiene bolsa). */
/**
 * Cuántos vídeos puede costar aceptar a un creador (#437): lo que cabe con lo libre, limitado por el máximo de vídeos
 * por creador de la campaña. «caben 13» con un máximo de 3 hacía pensar que ese creador iba a subir 13.
 */
export function fitPhrase(fit: number | null, maxPerCreator: number | null | undefined, priceCents: number): string {
  if (fit == null) return "";
  const v = (n: number) => `${n} vídeo${n === 1 ? "" : "s"}`;
  if (maxPerCreator == null || maxPerCreator <= 0) return `con lo libre caben ${v(fit)}`;
  if (fit >= maxPerCreator) return `puede subir hasta ${v(maxPerCreator)} (${formatMoney(maxPerCreator * priceCents)}) y caben con lo libre`;
  if (fit === 0) return `puede subir hasta ${v(maxPerCreator)}, pero ahora no cabe ninguno con lo libre`;
  return `puede subir hasta ${v(maxPerCreator)}, pero con lo libre solo caben ${fit}`;
}

export function videosThatFit(freeCents: number | null, priceCents: number, bonusCents?: number | null, bonusPoolLeftCents?: number | null): number | null {
  if (freeCents == null || priceCents <= 0) return null;
  if (!bonusCents || bonusCents <= 0) return Math.max(0, Math.floor(freeCents / priceCents));
  // Con bonus, cada aprobación reserva además su bonus (bonusReserveCents): se simula vídeo a vídeo.
  let free = freeCents;
  let pool = bonusPoolLeftCents ?? Number.POSITIVE_INFINITY;
  let n = 0;
  while (free >= priceCents && n < 10_000) {
    free -= priceCents;
    const r = bonusReserveCents(bonusCents, pool, free);
    free -= r;
    pool -= r;
    n++;
  }
  return n;
}

/**
 * Bonus que reserva approve_video al aprobar un vídeo: el bonus del creador, con tope en lo que queda de la bolsa de
 * bonus (bonus_pool_pct % de la bolsa − lo ya cobrado y reservado) y en lo libre de la bolsa tras el precio del vídeo.
 * Sin bolsa (`freeAfterPriceCents` null), el bonus entero.
 */
export function bonusReserveCents(bonusCents: number | null | undefined, bonusPoolLeftCents: number | null | undefined, freeAfterPriceCents: number | null): number {
  if (!bonusCents || bonusCents <= 0) return 0;
  if (freeAfterPriceCents == null) return bonusCents;
  return Math.max(0, Math.min(bonusCents, bonusPoolLeftCents ?? bonusCents, freeAfterPriceCents));
}

/** Lo que queda de la bolsa de bonus de una campaña (null sin bolsa). */
export function bonusPoolLeft(b: { bonus_pool_cents?: number | null; bonus_charged_cents?: number; bonus_reserved_cents?: number }): number | null {
  if (b.bonus_pool_cents == null) return null;
  return b.bonus_pool_cents - (b.bonus_charged_cents ?? 0) - (b.bonus_reserved_cents ?? 0);
}

/**
 * Coherencia de una campaña publicada tras cambiar sus datos (#341): la usan «Aplicar» una propuesta de cambios de la
 * organización (decideChangeRequest) y la edición directa del admin (updateCampaign). `endChanged`: solo entonces se
 * mira si la fecha de fin ya ha pasado (una campaña en marcha puede tener la suya en el pasado hasta que la tarea
 * diaria la termine). Una campaña publicada (no de macroinfluencers) siempre tiene fin y dura como mucho un mes (A6/N9
 * de la auditoría de Joan, 06/12/2026; la base de datos lo vuelve a comprobar en campaigns_one_month).
 */
export function changeRequestError(
  c: { start_date: string | null; end_date: string | null; suggested_min_cents: number | null; suggested_max_cents: number | null; max_creators: number | null; delivery_days: number | null; kind?: string | null },
  accepted: number,
  endChanged = false,
  today = todayMadrid(),
): No {
  if (endChanged && c.end_date && c.end_date < today) return "la fecha de fin ya ha pasado.";
  if (c.start_date && c.end_date && c.start_date > c.end_date) return "la fecha de fin quedaría antes de la de inicio.";
  if (c.kind !== "macro" && !c.end_date) return "la campaña necesita una fecha de fin.";
  if (endChanged) {
    const long = durationProblem(c.start_date, c.end_date, c.kind);
    if (long) return long.charAt(0).toLowerCase() + long.slice(1);
  }
  if (c.suggested_min_cents != null && c.suggested_max_cents != null && c.suggested_min_cents > c.suggested_max_cents) return "la orientación mínima quedaría por encima de la máxima.";
  if (c.max_creators != null && c.max_creators < accepted) return `el máximo de creadores (${c.max_creators}) quedaría por debajo de los ya aceptados (${accepted}).`;
  if (c.delivery_days != null && (!Number.isInteger(c.delivery_days) || c.delivery_days < 1 || c.delivery_days > 90)) return "el plazo para entregar el vídeo tiene que estar entre 1 y 90 días.";
  return null;
}

/**
 * Bolsa usada: lo gastado más lo comprometido (vídeos aprobados aún sin pagar con pay_on = publication, bonus
 * reservados de campañas anteriores, la reserva de la bolsa de premios y el precio apartado al aceptar a cada creador
 * que aún no ha enviado vídeo). Es lo que cuenta para «Bolsa agotada» y los avisos del 80/100 % (la misma cuenta que
 * campaign_committed en SQL, que suma campaign_agreed_reserved desde la 20261112120000).
 */
export function budgetUsedCents(b: { spent_cents: number; unpaid_cents?: number; bonus_reserved_cents?: number; prize_reserved_cents?: number; agreed_reserved_cents?: number }): number {
  return b.spent_cents + (b.unpaid_cents ?? 0) + (b.bonus_reserved_cents ?? 0) + (b.prize_reserved_cents ?? 0) + (b.agreed_reserved_cents ?? 0);
}

/**
 * Reserva de premios que aún no se ha apartado porque la campaña no está publicada (borrador o en revisión): la base de
 * datos solo la reserva al publicar (campaign_prize_reserved), así que hasta entonces «Libre» la incluía y luego bajaba
 * sola (#424). Se resta en pantalla para enseñar desde el principio lo que de verdad queda para vídeos.
 */
export function upcomingPrizeReserveCents(status: string, b: { prize_pool_cents?: number | null; prize_reserved_cents?: number }): number {
  if (!["draft", "pending_review", "pending_approval"].includes(status)) return 0;
  return Math.max(0, (b.prize_pool_cents ?? 0) - (b.prize_reserved_cents ?? 0));
}

/* ---------- Creadores dentro ---------- */

/** Motivos de aviso de la organización (#40): una categoría de la lista más el texto. */
export const WARNING_REASONS = { plazo: "No ha entregado en el plazo acordado", brief: "El vídeo no sigue el brief", calidad: "Calidad insuficiente", otro: "Otro motivo" } as const;
export type WarningCategory = keyof typeof WARNING_REASONS;
/** Las mismas categorías dichas al creador, que es quien recibe el aviso por email y lo ve en su cuenta. */
export const WARNING_REASONS_FOR_CREATOR: Record<WarningCategory, string> = { plazo: "No has entregado en el plazo acordado", brief: "El vídeo no sigue el brief", calidad: "Calidad insuficiente", otro: "Otro motivo" };

export function canRemoveCreator(app: ApplicationStatus): No {
  return app === "accepted" ? null : "Solo se puede dar de baja a creadores que están dentro.";
}

/** ¿Cuenta este vídeo como entregado para el plazo del primer vídeo? Los rechazados y anulados no (#152, #330). */
export const countsForDeadline = (v: { status: string }) => v.status !== "rejected" && v.status !== "cancelled";

/**
 * ¿Le falta algún vídeo por entregar? (SQL application_video_due.) Casi siempre es uno por creador; con más pactados
 * (videos_allowed: Ritmya le ha ofrecido otro, 29/12/2026) cuenta los entregados, sin los sustituidos.
 */
export function videoDue(app: { videos_allowed?: number | null }, videos: { status: string }[]): boolean {
  const allowed = app.videos_allowed ?? 1;
  if (allowed <= 1) return !videos.some(countsForDeadline);
  return videos.filter((v) => countsForDeadline(v) && v.status !== "replaced").length < allowed;
}

/**
 * Fuera de plazo: aceptado, con plazo vencido y sin ningún vídeo que cuente (#152). Una sola regla para el panel del
 * artista, la ficha del creador, el aviso de plazo de la tarea diaria y admin_counts (SQL application_overdue) (#330).
 */
/**
 * Plazo vencido sin vídeo que cuente. Solo en campañas aprobadas o en marcha (igual que application_overdue): terminada
 * o cancelada ya no se puede cumplir, y en pausa el plazo no corre (al reanudar se alarga lo que duró la pausa).
 */
export function isOverdue(app: { status: string; deadline_at: string | null; videos_allowed?: number | null }, videos: { status: string }[], now = new Date(), campaignStatus?: string): boolean {
  if (campaignStatus && !["approved", "active"].includes(campaignStatus)) return false;
  if (app.status !== "accepted" || !app.deadline_at) return false;
  if (new Date(app.deadline_at) >= now) return false;
  return videoDue(app, videos);
}

/**
 * «Darle más tiempo» (especificación de RITMYA, Pendientes de publicar): horas que se dan a un creador fuera de plazo
 * por defecto. Las reales, en Admin → Parámetros (extend_hours).
 */
export const DEADLINE_EXTRA_HOURS = 24;

/**
 * Nuevo plazo al darle más tiempo a un creador fuera de plazo: `hours` desde ahora, sin pasar del fin de la campaña
 * (`campaignEndIso`, fin del último día en Madrid). null si la campaña ya ha terminado o le quedaría menos de una hora.
 */
export function extendedDeadlineIso(now: Date, campaignEndIso: string | null, hours: number = DEADLINE_EXTRA_HOURS): string | null {
  const want = now.getTime() + hours * 3_600_000;
  const end = campaignEndIso ? new Date(campaignEndIso).getTime() : Infinity;
  const at = Math.min(want, end);
  return at - now.getTime() < 3_600_000 ? null : new Date(at).toISOString();
}

/**
 * Plazos automáticos (auditoría de Joan, 05/12/2026; expire_deadlines_queued): hasta cuándo puede el artista darle más
 * tiempo a un creador fuera de plazo (`windowHours` desde que venció) y cuándo saldrá solo. Con el tiempo extra ya
 * dado, sale al vencer este (sin otra ventana), y ya no se puede dar más. Pasada la ventana tampoco (la tarea horaria
 * lo da de baja en la siguiente pasada).
 */
export function overdueExit(app: { deadline_at: string | null; deadline_extended_at?: string | null }, windowHours: number, now: Date = new Date()): { canExtend: boolean; exitAt: string | null } {
  if (!app.deadline_at) return { canExtend: false, exitAt: null };
  if (app.deadline_extended_at) return { canExtend: false, exitAt: app.deadline_at };
  const exitAt = new Date(new Date(app.deadline_at).getTime() + windowHours * 3_600_000);
  return { canExtend: exitAt.getTime() > now.getTime(), exitAt: exitAt.toISOString() };
}

/* ---------- Vídeos ---------- */

/** Aprobar (#43): pendiente, campaña aprobada/en marcha/terminada (no pausada ni cancelada) y creador aceptado. */
export function canApproveVideo(video: VideoStatus, campaign: CampaignStatus, app: ApplicationStatus | null): No {
  if (video === "approved") return "Este vídeo ya está aprobado.";
  if (video !== "submitted" && video !== "changes_requested") return "Este vídeo ya no está pendiente de revisión.";
  if (campaign === "paused") return "La campaña está pausada: reanúdala para aprobar vídeos.";
  if (campaign !== "approved" && campaign !== "active" && campaign !== "finished") return "La campaña no está en marcha.";
  if (app !== "accepted") return "Este vídeo no corresponde a un creador aceptado en la campaña.";
  return null;
}

/**
 * «Pedir cambios» solo sobre un vídeo recién enviado y si el creador puede reenviarlo: no con la campaña terminada,
 * cancelada o con la fecha de fin pasada (igual que decide_video). «Rechazar» también sobre uno con cambios pedidos.
 */
export function canRequestChanges(video: VideoStatus, campaign?: { status: CampaignStatus; end_date?: string | null }, today?: string): No {
  if (video !== "submitted") return "Solo se piden cambios sobre un vídeo en revisión.";
  if (campaign && (campaign.status === "finished" || campaign.status === "cancelled" || (campaign.end_date && today && campaign.end_date < today))) {
    return "La campaña ya no admite subidas: el creador no podría enviar otra versión. Aprueba o rechaza el vídeo.";
  }
  return null;
}
export function canRejectVideo(video: VideoStatus): No {
  return video === "submitted" || video === "changes_requested" ? null : "Este vídeo ya no está pendiente de revisión.";
}

/** Comentario obligatorio para pedir cambios o rechazar (#252). */
export const MIN_REVIEW_COMMENT = 5;

/**
 * La organización puede anular una aprobación durante 48 h (#142), aunque el vídeo ya esté publicado o el creador haya
 * retirado el dinero (pregunta 5 de Codex, 21/12/2026): recupera el cargo y, si el creador ya lo retiró, se lo queda y
 * lo asume Ritmya. Igual que org_reverse_video.
 */
export const REVERSE_WINDOW_HOURS = 48;
export function canReverseApproval(video: VideoStatus, decidedAt: string | null, now = new Date()): No {
  if (video !== "approved") return "Solo se puede anular un vídeo aprobado.";
  if (!decidedAt || now.getTime() - new Date(decidedAt).getTime() > REVERSE_WINDOW_HOURS * 3600_000) return `Han pasado más de ${REVERSE_WINDOW_HOURS} h desde la aprobación: pide la anulación a Ritmya.`;
  return null;
}

/* ---------- Roles del equipo (#148) ---------- */

/** Explicación para quien no puede decidir vídeos (botones, acción de servidor y trigger dicen lo mismo). */
export const VIDEO_PERMISSION_HINT = "No tienes permiso para aprobar ni rechazar vídeos en esta organización. Pídele al responsable que te lo active en Datos y equipo.";

/**
 * Responsable (owner): equipo, datos de la organización y dinero (ampliar bolsa, cancelar campañas, anular
 * aprobaciones), y siempre puede decidir vídeos. Miembro: el día a día de las campañas (proponer y editar campañas,
 * decidir propuestas, avisos y bajas). Decidir vídeos («videos»: aprobar, pedir cambios o rechazar el borrador y dar
 * por buena o no su publicación) mueve dinero de la bolsa al creador: un miembro solo puede si el responsable le ha
 * activado el permiso (`can_review_videos`, S3-4). Lo mismo comprueba la base de datos (org_can_review_videos y el
 * función de trigger campaign_videos_reviewer_check, 20261105190100).
 */
export type OrgPermission = "team" | "org_data" | "money" | "campaigns" | "videos";
/** Rol y permisos de una persona del equipo (fila de organization_members o solo su rol). */
export type MemberPerms = MemberRole | { role: MemberRole | string; can_review_videos?: boolean | null };
export function memberCan(member: MemberPerms, perm: OrgPermission): boolean {
  const role = typeof member === "string" ? member : member.role;
  if (role === "owner") return true;
  if (perm === "campaigns") return true;
  if (perm === "videos") return typeof member !== "string" && member.can_review_videos === true;
  return false;
}
export const PERMISSION_DENIED: Record<OrgPermission, string> = {
  team: "Solo el responsable de la organización gestiona el equipo.",
  org_data: "Solo el responsable de la organización cambia sus datos.",
  money: "Solo el responsable de la organización puede hacer esto (mueve dinero).",
  campaigns: "Sin permiso.",
  videos: VIDEO_PERMISSION_HINT,
};

/* ---------- Avisos de bolsa (#143) ---------- */

/** Umbral de bolsa cruzado con un cargo (80 % o 100 %), o null. */
export function budgetThresholdCrossed(budgetCents: number | null, spentBefore: number, spentAfter: number): 80 | 100 | null {
  if (!budgetCents || budgetCents <= 0) return null;
  const before = spentBefore / budgetCents;
  const after = spentAfter / budgetCents;
  if (before < 1 && after >= 1) return 100;
  if (before < 0.8 && after >= 0.8) return 80;
  return null;
}

/* ---------- Archivos privados (#131) ---------- */

/** Una ruta guardada solo se firma si está dentro de su carpeta (sin `..`, `//` ni barras invertidas). */
export function isSafeFilePath(path: string, prefix: string): boolean {
  return path.startsWith(prefix) && path.length > prefix.length && !path.includes("..") && !path.includes("//") && !path.includes("\\");
}
