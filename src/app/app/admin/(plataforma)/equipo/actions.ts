"use server";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { dbErrorMessage } from "@/lib/db";
import { authEmails } from "@/lib/admin-data";
import { mailsInfo, sendEmails, simpleMail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { formatMoney } from "@/lib/pricing";
import { ADMIN_PERMISSIONS, ALL_PERMISSIONS, hasPermission, permissionError, type AdminPermission } from "@/lib/admin-permissions";
import { dualApprovalChangeNeedsApproval, dualApprovalTeamError, hadOtherManagerRecently, permissionApprovers, permissionsChangeApproval, permissionsChangeError, revokeAdminError, revokeAdminNeedsApproval } from "@/lib/admin-rules";
import { dualApprovalThresholdCents, execAdminPermissions, execDualApprovalConfig, execRevokeAdmin, requestApproval } from "@/lib/money-ops";
import { invalid, optionalNumber, uuid, z } from "@/lib/validation";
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
  const [{ data: admins, error }, threshold] = await Promise.all([activeAdmins(), dualApprovalThresholdCents()]);
  if (error) return { error: dbErrorMessage(error) };
  const target = admins?.find((a) => a.id === p.data.id);
  // Siempre tiene que quedar alguien que gestione los permisos y, con doble aprobación, dos personas que aprueben (#325).
  const blocked = permissionsChangeError(admins ?? [], p.data.id, next, threshold != null);
  if (blocked || !target) return { error: blocked ?? "Ese usuario no es un admin activo." };
  // Darse permisos a uno mismo, o (con doble aprobación) quitar a otra persona los que la sostienen, lo tiene que
  // aprobar otra persona con «Gestionar admins» (S3-1).
  const needs = permissionsChangeApproval(s.userId, p.data.id, target.admin_permissions, next, threshold != null);
  if (!needs) return execAdminPermissions(s.userId, { id: p.data.id, before: target.admin_permissions, next });
  const approvers = permissionApprovers(admins ?? [], s.userId);
  if (!approvers.length) {
    return {
      error:
        needs === "self_grant"
          ? "No puedes darte permisos a ti mismo sin que lo apruebe otra persona con «Gestionar admins», y ahora no hay nadie más con ese permiso. Pídeselo a otro admin."
          : "Con la doble aprobación activa, quitar «Gestionar admins», «Pagar cobros» o «Mover dinero» a otra persona lo tiene que aprobar alguien más con «Gestionar admins», y ahora no hay nadie. Da antes ese permiso a otra persona.",
    };
  }
  const name = (await authEmails([p.data.id])).get(p.data.id) || "un admin";
  const label = (perms: string[] | null) => (perms == null ? "todos los permisos" : perms.length ? perms.map((x) => ADMIN_PERMISSIONS.find((a) => a.id === x)?.label ?? x).join(", ") : "solo lectura");
  const what = needs === "self_grant" ? `Darse permisos a sí mismo: ${label(next)}` : `Cambiar los permisos de ${name} a: ${label(next)}`;
  const r = await requestApproval(s.userId, "admin_permissions", 0, { id: p.data.id, before: target.admin_permissions, next }, what);
  if (r.error) return r;
  const notice = await notifyAdmins(approvers.map((a) => a.id), `Petición pendiente: permisos de admin`, `${s.profile.full_name || s.email} ha pedido: ${what.toLowerCase()}. Tiene que aprobarlo otra persona con «Gestionar admins» desde Cobros y movimientos → Aprobaciones de dinero.`);
  return { ok: true, info: `${needs === "self_grant" ? "Son permisos para ti" : "Debilita la doble aprobación"}: queda pendiente de que otra persona con «Gestionar admins» lo apruebe. ${notice}` };
}

/**
 * Revocar a un admin (le quita el rol de admin; queda como cuenta normal). Exige «Gestionar admins»; no a uno mismo;
 * siempre queda alguien con «Gestionar admins» y, con la doble aprobación activa, dos personas que aprueben. Si la
 * persona tiene permisos que sostienen la doble aprobación, lo aprueba otra persona con «Gestionar admins» (S3-1).
 */
export async function revokeAdmin(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "admins.manage");
  if (denied) return { error: denied };
  const p = z.object({ id: uuid() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error);
  const [{ data: admins, error }, threshold] = await Promise.all([activeAdmins(), dualApprovalThresholdCents()]);
  if (error) return { error: dbErrorMessage(error) };
  const blocked = revokeAdminError(admins ?? [], s.userId, p.data.id, threshold != null);
  if (blocked) return { error: blocked };
  const target = admins!.find((a) => a.id === p.data.id)!;
  if (!revokeAdminNeedsApproval(target, threshold != null)) return execRevokeAdmin(s.userId, p.data.id);
  const approvers = permissionApprovers(admins ?? [], s.userId);
  if (!approvers.length) return { error: "Con la doble aprobación activa, revocar a alguien con «Gestionar admins», «Pagar cobros» o «Mover dinero» lo tiene que aprobar otra persona con «Gestionar admins», y ahora no hay nadie. Da antes ese permiso a otra persona." };
  const name = (await authEmails([p.data.id])).get(p.data.id) || "un admin";
  const what = `Revocar a ${name} como admin`;
  const r = await requestApproval(s.userId, "admin_revoke", 0, { id: p.data.id }, what);
  if (r.error) return r;
  const notice = await notifyAdmins(approvers.map((a) => a.id), "Petición pendiente: revocar un admin", `${s.profile.full_name || s.email} ha pedido: ${what.toLowerCase()}. Tiene que aprobarlo otra persona con «Gestionar admins» desde Cobros y movimientos → Aprobaciones de dinero.`);
  return { ok: true, info: `Debilita la doble aprobación: queda pendiente de que otra persona con «Gestionar admins» lo apruebe. ${notice}` };
}

/**
 * Importe a partir del cual un pago o ajuste necesita la aprobación de otra persona (#264). Vacío = desactivado.
 * #319: activarla exige dos admins que puedan aprobar pagos y dos que puedan aprobar movimientos; desactivarla o
 * subir el umbral lo tiene que aprobar otra persona con «Gestionar admins» (si no hay nadie más, se aplica y se
 * avisa por correo al resto de admins, salvo que otra persona tuviera ese permiso en las últimas 72 h, S3-1).
 */
export async function setDualApproval(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "admins.manage");
  if (denied) return { error: denied };
  const p = z.object({ dual_approval_above_eur: optionalNumber(z.number().min(1).max(1_000_000)) }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, { dual_approval_above_eur: "Importe" });
  const eur = p.data.dual_approval_above_eur ?? null;
  const nextCents = eur != null ? Math.round(eur * 100) : null;
  const [{ data: admins, error }, current] = await Promise.all([activeAdmins(), dualApprovalThresholdCents()]);
  if (error) return { error: dbErrorMessage(error) };
  if (nextCents === current) return { ok: true, info: "Sin cambios." };
  if (nextCents != null) {
    const team = dualApprovalTeamError(admins ?? []);
    if (team) return { error: team, fieldErrors: { dual_approval_above_eur: "No hay quien apruebe." } };
  }
  const what = nextCents == null ? "Desactivar la doble aprobación" : `Subir el umbral de doble aprobación de ${formatMoney(current!)} a ${formatMoney(nextCents)}`;
  const others = (admins ?? []).filter((a) => a.id !== s.userId);
  if (dualApprovalChangeNeedsApproval(current, nextCents)) {
    const approvers = others.filter((a) => hasPermission({ role: "admin", admin_permissions: a.admin_permissions }, "admins.manage"));
    if (approvers.length) {
      const r = await requestApproval(s.userId, "dual_approval_config", 0, { eur }, what);
      if (r.error) return r;
      const notice = await notifyAdmins(others.map((a) => a.id), `Petición pendiente: ${what.toLowerCase()}`, `${s.profile.full_name || s.email} ha pedido: ${what.toLowerCase()}. Tiene que aprobarlo otra persona con «Gestionar admins» desde Cobros y movimientos → Aprobaciones de dinero.`);
      return { ok: true, info: `Relaja un control de seguridad: queda pendiente de que otra persona con «Gestionar admins» lo apruebe. ${notice}` };
    }
    // Nadie más puede aprobarlo: se aplica, pero el resto de admins se entera… salvo que en las últimas 72 h otra
    // persona tuviera «Gestionar admins» (S3-1): quitarle el permiso no puede ser el camino para relajarlo solo.
    const since = new Date(Date.now() - 72 * 3600_000).toISOString();
    const { data: logs, error: logError } = await createAdminClient().from("activity_log").select("object_id, created_at, details").eq("action", "admin.permissions").gte("created_at", since);
    if (logError) return { error: dbErrorMessage(logError) };
    if (hadOtherManagerRecently(logs ?? [], s.userId)) {
      return { error: "En los últimos 3 días otra persona tenía «Gestionar admins»: para relajar la doble aprobación tiene que volver a haber alguien más con ese permiso que lo apruebe." };
    }
    const r = await execDualApprovalConfig(s.userId, { eur });
    if (r.error) return r;
    const notice = await notifyAdmins(others.map((a) => a.id), `Cambio en la doble aprobación`, `${s.profile.full_name || s.email} ha hecho este cambio: ${what.toLowerCase()}. Si no lo esperabas, revisa «Admins y permisos».`);
    return { ok: true, info: `${r.info} ${notice}` };
  }
  return execDualApprovalConfig(s.userId, { eur });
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
