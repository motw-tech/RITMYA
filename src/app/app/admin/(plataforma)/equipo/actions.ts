"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { dbErrorMessage } from "@/lib/db";
import { audit } from "@/lib/audit";
import { saveConfig } from "@/lib/config-write";
import { ALL_PERMISSIONS, permissionError, type AdminPermission } from "@/lib/admin-permissions";
import { invalid, optionalNumber, uuid, z } from "@/lib/validation";
import type { ActionState } from "@/lib/action-state";

/** Permisos de un admin (#264). «Todos» guarda null (también los que se añadan en el futuro). */
export async function setAdminPermissions(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "admins.manage");
  if (denied) return { error: denied };
  const p = z.object({ id: uuid(), all: z.literal("1").optional(), perms: z.array(z.enum(ALL_PERMISSIONS as [AdminPermission, ...AdminPermission[]])) }).safeParse({ ...Object.fromEntries(formData), perms: formData.getAll("perms") });
  if (!p.success) return invalid(p.error);
  const next: string[] | null = p.data.all ? null : [...new Set(p.data.perms)];
  const admin = createAdminClient();
  const { data: admins, error } = await admin.from("profiles").select("id, admin_permissions").eq("role", "admin").eq("status", "active");
  if (error) return { error: dbErrorMessage(error) };
  const target = admins?.find((a) => a.id === p.data.id);
  if (!target) return { error: "Ese usuario no es un admin activo." };
  // Siempre tiene que quedar alguien que pueda gestionar los permisos.
  const managers = (admins ?? []).filter((a) => (a.id === p.data.id ? next : a.admin_permissions) == null || (a.id === p.data.id ? next : a.admin_permissions)!.includes("admins.manage"));
  if (!managers.length) return { error: "Tiene que quedar al menos un admin con «Gestionar admins»." };
  const { error: upError } = await admin.from("profiles").update({ admin_permissions: next }).eq("id", p.data.id).eq("role", "admin");
  if (upError) return { error: dbErrorMessage(upError) };
  await audit(s.userId, "admin.permissions", "profile", p.data.id, { before: { admin_permissions: target.admin_permissions }, after: { admin_permissions: next } });
  revalidatePath("/app/admin/equipo");
  return { ok: true, info: "Permisos guardados." };
}

/** Importe a partir del cual un pago o ajuste necesita la aprobación de otra persona (#264). Vacío = desactivado. */
export async function setDualApproval(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "admins.manage");
  if (denied) return { error: denied };
  const p = z.object({ dual_approval_above_eur: optionalNumber(z.number().min(1).max(1_000_000)) }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, { dual_approval_above_eur: "Importe" });
  const r = await saveConfig("admin.security", { dual_approval_above_eur: p.data.dual_approval_above_eur ?? null }, s.userId, { description: "Seguridad del admin: doble aprobación de pagos y ajustes", revalidate: [["/app/admin/equipo", "page"], ["/app/admin/dinero", "page"]] });
  return r.ok ? { ok: true, info: p.data.dual_approval_above_eur ? "Guardado: a partir de ahora, los importes mayores necesitan una segunda persona." : "Doble aprobación desactivada." } : { error: r.error };
}
