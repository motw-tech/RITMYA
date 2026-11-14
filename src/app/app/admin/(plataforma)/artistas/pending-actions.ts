"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { permissionError } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { dbErrorMessage } from "@/lib/db";
import { invalid, uuid, z } from "@/lib/validation";
import { eurosToCents } from "@/lib/invoices";
import type { ActionState } from "@/lib/action-state";

const PATH = "/app/admin/artistas";
const LABELS = { name: "Nombre", song: "Canción", budget: "Presupuesto", notes: "Notas" };

const fields = z.object({
  name: z.string().trim().min(1, "Escribe el nombre.").max(200, "Como mucho 200 caracteres."),
  song: z.string().trim().max(200, "Como mucho 200 caracteres.").catch(""),
  budget: z.string().trim().max(20).catch(""),
  notes: z.string().trim().max(2000, "Como mucho 2000 caracteres.").catch(""),
});

function row(fd: FormData): { ok: true; value: { name: string; song: string | null; budget_cents: number | null; notes: string | null } } | { ok: false; state: ActionState } {
  const p = fields.safeParse(Object.fromEntries(fd));
  if (!p.success) return { ok: false, state: invalid(p.error, LABELS) };
  const budget = p.data.budget ? eurosToCents(p.data.budget) : null;
  if (p.data.budget && budget == null) return { ok: false, state: { error: "Presupuesto no válido.", fieldErrors: { budget: "Escribe un importe en euros, p. ej. 1.500 o 1500,50." } } };
  return { ok: true, value: { name: p.data.name, song: p.data.song || null, budget_cents: budget, notes: p.data.notes || null } };
}

/** Añade un acuerdo cerrado pendiente de dar de alta. */
export async function addPendingDeal(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const r = row(fd);
  if (!r.ok) return r.state;
  const { error } = await createAdminClient().from("admin_pending_deals").insert({ ...r.value, created_by: s.userId });
  if (error) return { error: dbErrorMessage(error) };
  revalidatePath(PATH);
  return { ok: true };
}

/** Edita uno. */
export async function updatePendingDeal(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const denied = permissionError((await requireRole("admin")).profile, "platform.manage");
  if (denied) return { error: denied };
  const id = uuid().safeParse(fd.get("id"));
  if (!id.success) return { error: "No encontrado." };
  const r = row(fd);
  if (!r.ok) return r.state;
  const { error } = await createAdminClient().from("admin_pending_deals").update(r.value).eq("id", id.data);
  if (error) return { error: dbErrorMessage(error) };
  revalidatePath(PATH);
  return { ok: true };
}

/** Lo quita de la lista (ya dado de alta o descartado). */
export async function deletePendingDeal(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const denied = permissionError((await requireRole("admin")).profile, "platform.manage");
  if (denied) return { error: denied };
  const id = uuid().safeParse(fd.get("id"));
  if (!id.success) return { error: "No encontrado." };
  const { error } = await createAdminClient().from("admin_pending_deals").delete().eq("id", id.data);
  if (error) return { error: dbErrorMessage(error) };
  revalidatePath(PATH);
  return { ok: true };
}
