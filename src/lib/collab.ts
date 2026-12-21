/**
 * Colaboraciones directas con pasos (bloque 6b, petición de Joan del 18/12/2026). Lo comparten el panel del creador,
 * el del artista y la tarea horaria. La regla vive en la base de datos (20261222100000_pasos_colaboracion.sql):
 *   · Macroinfluencer: borrador → publicar.
 *   · Creador de contenido de música: guion → borrador → publicar.
 * Cada paso, 24 h desde que empieza; aviso 4 h antes; al vencer, el artista da 24 h más (una vez por paso) o cancela
 * (lo aprobado se mantiene; lo que no se entregó vuelve a su saldo libre); si no hace nada en 24 h, se cancela sola.
 * Con varios vídeos, cada uno tiene su guion y su borrador (pregunta 9 de Codex, 21/12/2026). En pausa el plazo se
 * congela y al reanudar queda el tiempo que faltaba (pregunta 1).
 */
export type CollabType = "macro" | "music";
export type CollabStage = "script" | "draft" | "publish";
export type CollabStepKind = Exclude<CollabStage, "publish">;

export const COLLAB_HOURS = 24;
export const COLLAB_WARN_HOURS = 4;

export const COLLAB_STAGES: Record<CollabType, CollabStage[]> = {
  macro: ["draft", "publish"],
  music: ["script", "draft", "publish"],
};

export const STAGE_LABEL: Record<CollabStage, string> = { script: "Guion", draft: "Borrador", publish: "Publicar" };
/** «el guion», «el borrador», «el vídeo publicado»: para frases. */
export const STAGE_NOUN: Record<CollabStage, string> = { script: "el guion", draft: "el borrador", publish: "el vídeo publicado" };

export const COLLAB_TYPE_LABEL: Record<CollabType, string> = { macro: "macroinfluencer", music: "creador de contenido de música" };

export function isCollabType(v: unknown): v is CollabType {
  return v === "macro" || v === "music";
}
export function isCollabStage(v: unknown): v is CollabStage {
  return v === "script" || v === "draft" || v === "publish";
}

/** Estado del plazo del paso en curso, para los dos paneles. */
export type StageClock =
  | { kind: "running"; dueAt: string; hoursLeft: number; soon: boolean }
  | { kind: "reviewing" }
  | { kind: "expired"; extended: boolean; cancelAt: string | null }
  | { kind: "paused" }
  | { kind: "none" };

export function stageClock(
  app: { collab_stage: string | null; stage_due_at: string | null; stage_expired_at: string | null; stage_extended: boolean },
  now: Date = new Date(),
  /** Campaña en pausa: el plazo no corre (al reanudarla, queda el tiempo que faltaba). */
  paused = false,
): StageClock {
  if (!isCollabStage(app.collab_stage)) return { kind: "none" };
  if (paused && (app.stage_due_at || app.stage_expired_at)) return { kind: "paused" };
  if (app.stage_expired_at) {
    const cancelAt = new Date(new Date(app.stage_expired_at).getTime() + COLLAB_HOURS * 3600_000).toISOString();
    return { kind: "expired", extended: app.stage_extended, cancelAt };
  }
  if (!app.stage_due_at) return { kind: "reviewing" };
  const ms = new Date(app.stage_due_at).getTime() - now.getTime();
  // Vencido pero la tarea horaria aún no lo ha marcado: se enseña ya como vencido.
  if (ms <= 0) return { kind: "expired", extended: app.stage_extended, cancelAt: null };
  const hoursLeft = Math.max(0, Math.ceil(ms / 3600_000));
  return { kind: "running", dueAt: app.stage_due_at, hoursLeft, soon: ms <= COLLAB_WARN_HOURS * 3600_000 };
}

/** «Vídeo 2 de 3» en una colaboración de varios vídeos; null si es de uno solo. */
export function pieceLabel(piece: number | null | undefined, total: number | null | undefined): string | null {
  const n = Math.max(1, total ?? 1);
  if (n <= 1) return null;
  return `Vídeo ${Math.min(Math.max(1, piece ?? 1), n)} de ${n}`;
}

/** Texto corto del tiempo que queda: «Quedan 5 h», «Queda menos de 1 h». */
export function hoursLeftText(hours: number): string {
  if (hours <= 1) return "Queda menos de 1 h";
  return `Quedan ${hours} h`;
}
