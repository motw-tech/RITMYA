"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { dbErrorMessage } from "@/lib/db";
import { audit } from "@/lib/audit";
import { authEmails } from "@/lib/admin-data";
import { mailsInfo, sendEmails, simpleMail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { formatMoney } from "@/lib/pricing";
import { ALL_PERMISSIONS, hasPermission, permissionError, type AdminPermission } from "@/lib/admin-permissions";
import { dualApprovalChangeNeedsApproval, dualApprovalTeamError, permissionsChangeError } from "@/lib/admin-rules";
import { dualApprovalThresholdCents, execDualApprovalConfig, requestApproval } from "@/lib/money-ops";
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
  const admin = createAdminClient();
  const [{ data: admins, error }, threshold] = await Promise.all([activeAdmins(), dualApprovalThresholdCents()]);
  if (error) return { error: dbErrorMessage(error) };
  const target = admins?.find((a) => a.id === p.data.id);
  // Siempre tiene que quedar alguien que gestione los permisos y, con doble aprobación, dos personas que aprueben (#325).
  const blocked = permissionsChangeError(admins ?? [], p.data.id, next, threshold != null);
  if (blocked || !target) return { error: blocked ?? "Ese usuario no es un admin activo." };
  const { error: upError } = await admin.from("profiles").update({ admin_permissions: next }).eq("id", p.data.id).eq("role", "admin");
  if (upError) return { error: dbErrorMessage(upError) };
  await audit(s.userId, "admin.permissions", "profile", p.data.id, { before: { admin_permissions: target.admin_permissions }, after: { admin_permissions: next } });
  revalidatePath("/app/admin/equipo");
  return { ok: true, info: "Permisos guardados." };
}

/**
 * Importe a partir del cual un pago o ajuste necesita la aprobación de otra persona (#264). Vacío = desactivado.
 * #319: activarla exige dos admins que puedan aprobar pagos y dos que puedan aprobar movimientos; desactivarla o
 * subir el umbral lo tiene que aprobar otra persona con «Gestionar admins» (si no hay nadie más, se aplica y se
 * avisa por correo al resto de admins).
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
    // Nadie más puede aprobarlo: se aplica, pero el resto de admins se entera.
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
