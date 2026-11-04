import type { CampaignStatus } from "@/lib/database.types";

/**
 * Cambios de estado de una campaña que puede hacer el admin (#165). Se comprueban en el servidor: una transición
 * que no está aquí devuelve error aunque se llame a la acción directamente. Sin "server-only": los botones de la
 * ficha se pintan con la misma tabla.
 *
 * - Terminada y cancelada son finales (para repetirla, «Duplicar»). Una cancelada ya no vuelve a borrador: al
 *   cancelarla se dieron de baja sus creadores y se cerraron sus vídeos, y reabrirla dejaría ese historial colgando.
 */
export const ADMIN_TRANSITIONS: Record<CampaignStatus, CampaignStatus[]> = {
  draft: ["pending_approval", "cancelled"],
  // Propuesta por la organización: se aprueba o se devuelve desde «Campañas en revisión» (revision-actions).
  pending_review: ["cancelled"],
  pending_approval: ["approved", "draft", "cancelled"],
  approved: ["active", "paused", "finished", "cancelled"],
  active: ["paused", "finished", "cancelled"],
  paused: ["active", "finished", "cancelled"],
  finished: [],
  cancelled: [],
};

export function canTransition(from: CampaignStatus, to: CampaignStatus): boolean {
  return ADMIN_TRANSITIONS[from]?.includes(to) ?? false;
}

/** Texto del botón para cada destino (según el origen). */
export function transitionLabel(from: CampaignStatus, to: CampaignStatus): string {
  switch (to) {
    case "pending_approval":
      return "Enviar a aprobar";
    case "pending_review":
      return "Enviar a revisión";
    case "approved":
      return "Aprobar en nombre de la organización";
    case "active":
      return from === "paused" ? "Reanudar" : "Poner en marcha";
    case "paused":
      return "Pausar";
    case "finished":
      return "Terminar";
    case "cancelled":
      return "Cancelar";
    case "draft":
      return "Volver a borrador";
  }
}

/** Qué pasa al confirmar (se enseña antes de ejecutar) (#165, #186). */
export function transitionEffect(to: CampaignStatus): string | null {
  switch (to) {
    case "approved":
      return "Quedará como aprobada por la organización (constará que lo hiciste tú) y se avisará a su equipo. Los creadores podrán apuntarse.";
    case "paused":
      return "No entrarán creadores nuevos ni se podrán subir vídeos. Se avisa a los creadores aceptados y a la organización.";
    case "finished":
      return "Se cierra la campaña: se rechazan las propuestas pendientes y los vídeos a la espera de cambios. Los vídeos ya enviados aún se pueden revisar. Se avisa a creadores y organización.";
    case "cancelled":
      return "Se rechazan las propuestas pendientes y los vídeos sin aprobar (los aprobados se mantienen). Se avisa a los creadores aceptados, a los que tenían propuesta y a la organización.";
    default:
      return null;
  }
}

/**
 * La organización (responsable) termina su campaña antes de la fecha de fin (#F3): solo una publicada (aprobada, en
 * marcha o pausada). Igual que finish_campaign; la tarea diaria la termina sola al pasar la fecha de fin.
 */
export function canFinishCampaign(status: CampaignStatus): string | null {
  if (status === "approved" || status === "active" || status === "paused") return null;
  if (status === "finished" || status === "cancelled") return "La campaña ya está cerrada.";
  return "Solo se termina una campaña publicada.";
}

/** Qué pasa al terminar (se enseña antes de confirmar en el panel de la organización). */
export const FINISH_EFFECT_ORG = "Se cierran las propuestas pendientes y los vídeos a la espera de cambios; los creadores dentro ya no pueden subir vídeos nuevos. Los vídeos enviados aún se pueden revisar y los aprobados se mantienen. Avisamos a los creadores. No se puede deshacer.";
