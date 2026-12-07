"use server";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { dbErrorMessage } from "@/lib/db";
import { authEmails } from "@/lib/admin-data";
import { mailsInfo, sendEmails, simpleMail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { ADMIN_PERMISSIONS, ALL_PERMISSIONS, permissionError, type AdminPermission } from "@/lib/admin-permissions";
import { permissionApprovers, permissionsChangeApproval, permissionsChangeError, revokeAdminError } from "@/lib/admin-rules";
import { execAdminPermissions, execRevokeAdmin, requestApproval } from "@/lib/money-ops";
import { invalid, uuid, z } from "@/lib/validation";
import type { ActionState } from "@/lib/action-state";

async function activeAdmins() {
  return createAdminClient().from("profiles").select("id, admin_permissions").eq("role", "admin").eq("status", "active");
}

/** Permisos de un admin (#264). «Todos» guarda null (también los que se añadan en el futuro). */
export async function setAdminPermissions(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "admins.manage");
  if (denied) return { error: denied };
  const p = z.object({ id: uuid(), all: z.literal("1").optional(), perms: z.array(z.enum(ALL_PERMISSIONS as [AdminPermission, ...AdminPermission[]])) }).safeParse({ ...Object.fromEntries(formData), perms: formData.getAll("perms") });
  if (!p.success) return invalid(p.error);
  const next: string[] | null = p.data.all ? null : [...new Set(p.data.perms)];
  const { data: admins, error } = await activeAdmins();
  if (error) return { error: dbErrorMessage(error) };
  const target = admins?.find((a) => a.id === p.data.id);
  // Siempre tiene que quedar alguien que gestione los permisos (#325).
  const blocked = permissionsChangeError(admins ?? [], p.data.id, next);
  if (blocked || !target) return { error: blocked ?? "Ese usuario no es un admin activo." };
  // Darse permisos a uno mismo lo tiene que aprobar otra persona con «Gestionar admins» (S3-1).
  const needs = permissionsChangeApproval(s.userId, p.data.id, target.admin_permissions, next);
  if (!needs) return execAdminPermissions(s.userId, { id: p.data.id, before: target.admin_permissions, next });
  const approvers = permissionApprovers(admins ?? [], s.userId);
  if (!approvers.length) {
    return { error: "No puedes darte permisos a ti mismo sin que lo apruebe otra persona con «Gestionar admins», y ahora no hay nadie más con ese permiso. Pídeselo a otro admin." };
  }
  const label = (perms: string[] | null) => (perms == null ? "todos los permisos" : perms.length ? perms.map((x) => ADMIN_PERMISSIONS.find((a) => a.id === x)?.label ?? x).join(", ") : "solo lectura");
  const what = `Darse permisos a sí mismo: ${label(next)}`;
  const r = await requestApproval(s.userId, "admin_permissions", 0, { id: p.data.id, before: target.admin_permissions, next }, what);
  if (r.error) return r;
  const notice = await notifyAdmins(approvers.map((a) => a.id), `Petición pendiente: permisos de admin`, `${s.profile.full_name || s.email} ha pedido: ${what.toLowerCase()}. Tiene que aprobarlo otra persona con «Gestionar admins» desde Cobros y movimientos → Aprobaciones de dinero.`);
  return { ok: true, info: `Son permisos para ti: queda pendiente de que otra persona con «Gestionar admins» lo apruebe. ${notice}` };
}

/**
 * Revocar a un admin (le quita el rol de admin; queda como cuenta normal). Exige «Gestionar admins»; no a uno mismo;
 * siempre queda alguien con «Gestionar admins». Queda en Actividad (admin.revoked).
 */
export async function revokeAdmin(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "admins.manage");
  if (denied) return { error: denied };
  const p = z.object({ id: uuid() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error);
  const { data: admins, error } = await activeAdmins();
  if (error) return { error: dbErrorMessage(error) };
  const blocked = revokeAdminError(admins ?? [], s.userId, p.data.id);
  if (blocked) return { error: blocked };
  return execRevokeAdmin(s.userId, p.data.id);
}

/** Aviso por correo a otros admins (cambios en los controles de seguridad, #319). */
async function notifyAdmins(ids: string[], title: string, text: string): Promise<string> {
  if (!ids.length) return "No hay más admins a quien avisar.";
  const emails = await authEmails(ids);
  const sent = await sendEmails(
    [...emails.values()].filter(Boolean).map((email) => simpleMail(email, title, text, { label: "Admins y permisos", href: `${siteUrl()}/app/admin/equipo` }, "admin.security")),
  );
  return mailsInfo(sent, "admin(s)");
}
