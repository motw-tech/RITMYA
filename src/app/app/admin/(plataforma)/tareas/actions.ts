"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { permissionError } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { dbErrorMessage } from "@/lib/db";
import { invalid, uuid, z } from "@/lib/validation";
import { TASK_STATUSES, type AdminTask } from "@/lib/admin-tasks";
import type { ActionState } from "@/lib/action-state";

const PATH = "/app/admin/tareas";
const COLS = "id, title, notes, status, position, assignee";
const LABELS = { title: "Título", notes: "Notas", assignee: "Responsable" };

const fields = z.object({
  title: z.string().trim().min(1, "Escribe la tarea.").max(200, "Como mucho 200 caracteres."),
  notes: z.string().trim().max(4000, "Como mucho 4000 caracteres."),
  assignee: z.union([z.literal(""), uuid()]),
});
export type TaskInput = z.input<typeof fields>;

const status = z.enum(TASK_STATUSES);

/** Crea una tarea al final de la columna `col`. */
export async function createTask(input: TaskInput, col: AdminTask["status"]): Promise<ActionState & { task?: AdminTask }> {
  const s = await requireRole("admin");
  // Las tareas del equipo: quien gestiona la plataforma (un admin de solo lectura las ve, no las cambia).
  const deniedTask = permissionError(s.profile, "platform.manage");
  if (deniedTask) return { error: deniedTask };
  const p = fields.safeParse(input);
  const c = status.safeParse(col);
  if (!p.success) return invalid(p.error, LABELS);
  if (!c.success) return { error: "Columna no válida." };
  const admin = createAdminClient();
  const last = await admin.from("admin_tasks").select("position").eq("status", c.data).order("position", { ascending: false }).limit(1).maybeSingle();
  if (last.error) return { error: dbErrorMessage(last.error) };
  const { data, error } = await admin
    .from("admin_tasks")
    .insert({ title: p.data.title, notes: p.data.notes || null, assignee: p.data.assignee || null, status: c.data, position: (last.data?.position ?? 0) + 1, created_by: s.userId })
    .select(COLS)
    .single();
  if (error) return { error: dbErrorMessage(error) };
  revalidatePath(PATH);
  return { ok: true, id: data.id, task: data as AdminTask };
}

export async function updateTask(id: string, input: TaskInput): Promise<ActionState> {
  const deniedTask = permissionError((await requireRole("admin")).profile, "platform.manage");
  if (deniedTask) return { error: deniedTask };
  if (!uuid().safeParse(id).success) return { error: "Tarea no válida." };
  const p = fields.safeParse(input);
  if (!p.success) return invalid(p.error, LABELS);
  const { data, error } = await createAdminClient()
    .from("admin_tasks")
    .update({ title: p.data.title, notes: p.data.notes || null, assignee: p.data.assignee || null })
    .eq("id", id)
    .select("id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data.length) return { error: "Esta tarea ya no existe." };
  revalidatePath(PATH);
  return { ok: true };
}

/** Mueve una tarea a otra columna o de sitio (la posición la calcula el tablero: punto medio entre sus vecinas). */
export async function moveTask(id: string, col: AdminTask["status"], position: number): Promise<ActionState> {
  const deniedTask = permissionError((await requireRole("admin")).profile, "platform.manage");
  if (deniedTask) return { error: deniedTask };
  if (!uuid().safeParse(id).success) return { error: "Tarea no válida." };
  const c = status.safeParse(col);
  if (!c.success || !Number.isFinite(position)) return { error: "Destino no válido." };
  const { data, error } = await createAdminClient().from("admin_tasks").update({ status: c.data, position }).eq("id", id).select("id");
  if (error) return { error: dbErrorMessage(error) };
  if (!data.length) return { error: "Esta tarea ya no existe." };
  revalidatePath(PATH);
  return { ok: true };
}

export async function deleteTask(id: string): Promise<ActionState> {
  const deniedTask = permissionError((await requireRole("admin")).profile, "platform.manage");
  if (deniedTask) return { error: deniedTask };
  if (!uuid().safeParse(id).success) return { error: "Tarea no válida." };
  const { error } = await createAdminClient().from("admin_tasks").delete().eq("id", id);
  if (error) return { error: dbErrorMessage(error) };
  revalidatePath(PATH);
  return { ok: true };
}
