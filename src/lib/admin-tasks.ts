import type { AdminTaskStatus } from "@/lib/database.types";

/** Columnas del tablero de tareas del admin, en orden. */
export const TASK_COLUMNS: { key: AdminTaskStatus; label: string }[] = [
  { key: "backlog", label: "Backlog" },
  { key: "doing", label: "En proceso" },
  { key: "done", label: "Listas" },
  { key: "later", label: "Para más tarde" },
];

export const TASK_STATUSES = TASK_COLUMNS.map((c) => c.key) as [AdminTaskStatus, ...AdminTaskStatus[]];

export interface AdminTask {
  id: string;
  title: string;
  notes: string | null;
  status: AdminTaskStatus;
  position: number;
  assignee: string | null;
}

/**
 * Posición para una tarjeta que va entre `before` y `after` (las posiciones de sus vecinas en la columna, o null si
 * no hay). Punto medio: así no hay que renumerar la columna al mover una tarjeta.
 */
export function positionBetween(before: number | null, after: number | null): number {
  if (before == null && after == null) return 1;
  if (before == null) return (after as number) - 1;
  if (after == null) return before + 1;
  return (before + after) / 2;
}

/**
 * Lleva la tarea `id` a la columna `status`, delante de la tarea `beforeId` (o al final si es null). Devuelve la
 * nueva posición, o null si no cambia nada.
 */
export function placeTask(tasks: AdminTask[], id: string, status: AdminTaskStatus, beforeId: string | null): number | null {
  const col = tasks.filter((t) => t.status === status && t.id !== id).sort((a, b) => a.position - b.position);
  const idx = beforeId ? col.findIndex((t) => t.id === beforeId) : -1;
  const at = idx === -1 ? col.length : idx;
  const pos = positionBetween(col[at - 1]?.position ?? null, col[at]?.position ?? null);
  const current = tasks.find((t) => t.id === id);
  if (current && current.status === status) {
    // Misma columna y mismo hueco: no se mueve.
    const sorted = tasks.filter((t) => t.status === status).sort((a, b) => a.position - b.position);
    const i = sorted.findIndex((t) => t.id === id);
    if ((sorted[i + 1]?.id ?? null) === beforeId) return null;
  }
  return pos;
}
