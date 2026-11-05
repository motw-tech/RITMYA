import { describe, expect, it } from "vitest";
import { hasPermission, permissionError } from "@/lib/admin-permissions";
import { APPROVAL_PERMISSION, approvalBlocker, cancelBlocker, dualApprovalChangeNeedsApproval, dualApprovalTeamError, hadOtherManagerRecently, needsDualApproval, permissionApprovers, permissionsChangeApproval, permissionsChangeError, revokeAdminError, revokeAdminNeedsApproval } from "@/lib/admin-rules";
import { ADMIN_TRANSITIONS, canTransition } from "@/lib/campaign-transitions";
import { prizeAmountEur, prizeDescription, quarterFromKey } from "@/app/app/admin/(plataforma)/ranking/prize";
import type { CampaignStatus, MoneyApprovalKind } from "@/lib/database.types";

/** Controles de seguridad del dinero en el admin (#325). */

const admin = (perms: string[] | null) => ({ role: "admin", admin_permissions: perms });

describe("permisos de admin", () => {
  it("null = todos los permisos (admins que ya existían)", () => {
    expect(hasPermission(admin(null), "money.pay")).toBe(true);
    expect(hasPermission(admin(null), "admins.manage")).toBe(true);
    expect(permissionError(admin(null), "money.adjust")).toBeNull();
  });

  it("[] = solo lectura", () => {
    expect(hasPermission(admin([]), "money.pay")).toBe(false);
    expect(permissionError(admin([]), "money.adjust")).toMatch(/Mover dinero/);
    // Tampoco gestiona campañas, creadores ni vinculaciones.
    expect(hasPermission(admin([]), "platform.manage")).toBe(false);
    expect(permissionError(admin([]), "platform.manage")).toMatch(/Gestionar campañas/);
    expect(hasPermission(admin(null), "platform.manage")).toBe(true);
    expect(hasPermission(admin(["platform.manage"]), "platform.manage")).toBe(true);
  });

  it("la penalización económica se aprueba con «Mover dinero»", () => {
    expect(approvalBlocker({ kind: "strike_penalty", requested_by: "a1", status: "pending" }, { userId: "a2", profile: admin(["platform.manage"]) })).toMatch(/No tienes permiso/);
    expect(approvalBlocker({ kind: "strike_penalty", requested_by: "a1", status: "pending" }, { userId: "a2", profile: admin(["money.adjust"]) })).toBeNull();
  });

  it("lista = solo esos permisos", () => {
    expect(hasPermission(admin(["money.pay"]), "money.pay")).toBe(true);
    expect(hasPermission(admin(["money.pay"]), "money.adjust")).toBe(false);
  });

  it("quien no es admin no tiene ningún permiso aunque la lista sea null", () => {
    expect(hasPermission({ role: "creator", admin_permissions: null }, "money.pay")).toBe(false);
    expect(hasPermission({ role: "artist" }, "access.links")).toBe(false);
  });
});

describe("doble aprobación", () => {
  const row = (kind: MoneyApprovalKind, requested_by = "a1", status = "pending") => ({ kind, requested_by, status });

  it("nadie aprueba su propia petición", () => {
    expect(approvalBlocker(row("earning", "a1"), { userId: "a1", profile: admin(null) })).toMatch(/propia petición/);
  });

  it("se exige el permiso del tipo de operación", () => {
    expect(approvalBlocker(row("payout_paid"), { userId: "a2", profile: admin(["money.adjust"]) })).toMatch(/No tienes permiso/);
    expect(approvalBlocker(row("payout_paid"), { userId: "a2", profile: admin(["money.pay"]) })).toBeNull();
    expect(approvalBlocker(row("earning"), { userId: "a2", profile: admin(["money.pay"]) })).toMatch(/No tienes permiso/);
    expect(approvalBlocker(row("dual_approval_config"), { userId: "a2", profile: admin(["money.pay", "money.adjust"]) })).toMatch(/No tienes permiso/);
    expect(approvalBlocker(row("dual_approval_config"), { userId: "a2", profile: admin(["admins.manage"]) })).toBeNull();
  });

  it("una petición ya decidida no se vuelve a decidir", () => {
    expect(approvalBlocker(row("earning", "a1", "approved"), { userId: "a2", profile: admin(null) })).toMatch(/ya no está pendiente/);
  });

  it("todas las operaciones tienen permiso de aprobación", () => {
    for (const k of ["payout_paid", "payout_batch_confirm", "payout_adyen", "earning", "org_transaction", "org_tx_reverse", "earning_status", "org_credit", "dual_approval_config", "strike_penalty", "payout_batch_cancel", "payout_return", "admin_permissions", "admin_revoke"] as MoneyApprovalKind[]) {
      expect(APPROVAL_PERMISSION[k]).toBeTruthy();
    }
  });

  it("el umbral se compara en valor absoluto (un ajuste negativo también)", () => {
    expect(needsDualApproval(100_000, 500_000)).toBe(true);
    expect(needsDualApproval(100_000, -500_000)).toBe(true);
    expect(needsDualApproval(100_000, -100_000)).toBe(false);
    expect(needsDualApproval(100_000, 99_999)).toBe(false);
    expect(needsDualApproval(null, -5_000_000)).toBe(false);
  });

  it("solo quien la pidió la retira, mientras está pendiente", () => {
    expect(cancelBlocker({ status: "pending", requested_by: "a1" }, "a1")).toBeNull();
    expect(cancelBlocker({ status: "pending", requested_by: "a1" }, "a2")).toMatch(/Solo quien la pidió/);
    expect(cancelBlocker({ status: "approved", requested_by: "a1" }, "a1")).toMatch(/ya no está pendiente/);
  });

  it("activarla exige dos admins con «Pagar cobros» y dos con «Mover dinero»", () => {
    expect(dualApprovalTeamError([{ id: "a1", admin_permissions: null }])).toMatch(/dos admins/);
    expect(dualApprovalTeamError([{ id: "a1", admin_permissions: null }, { id: "a2", admin_permissions: ["money.pay"] }])).toMatch(/ahora hay 2 y 1/);
    expect(dualApprovalTeamError([{ id: "a1", admin_permissions: null }, { id: "a2", admin_permissions: ["money.pay", "money.adjust"] }])).toBeNull();
  });

  it("desactivarla o subir el umbral necesita a otra persona; bajarlo o activarla, no", () => {
    expect(dualApprovalChangeNeedsApproval(100_000, null)).toBe(true);
    expect(dualApprovalChangeNeedsApproval(100_000, 200_000)).toBe(true);
    expect(dualApprovalChangeNeedsApproval(100_000, 50_000)).toBe(false);
    expect(dualApprovalChangeNeedsApproval(null, 50_000)).toBe(false);
  });
});

describe("gestión de admins", () => {
  const team = [
    { id: "a1", admin_permissions: null },
    { id: "a2", admin_permissions: ["money.pay", "money.adjust"] },
  ];

  it("revocar un admin: no a uno mismo ni al último con «Gestionar admins»", () => {
    expect(revokeAdminError(team, "a1", "a1", false)).toMatch(/a ti mismo/);
    expect(revokeAdminError(team, "a2", "a1", false)).toMatch(/al menos un admin con «Gestionar admins»/);
    expect(revokeAdminError(team, "a1", "a2", false)).toBeNull();
    expect(revokeAdminError(team, "a1", "a9", false)).toMatch(/no es un admin activo/);
    // Con la doble aprobación, sin dos personas que aprueben no se puede.
    expect(revokeAdminError(team, "a1", "a2", true)).toMatch(/doble aprobación/);
    expect(revokeAdminNeedsApproval({ id: "a2", admin_permissions: ["money.pay"] }, true)).toBe(true);
    expect(revokeAdminNeedsApproval({ id: "a2", admin_permissions: [] }, true)).toBe(false);
    expect(revokeAdminNeedsApproval({ id: "a2", admin_permissions: null }, false)).toBe(false);
  });

  it("no se puede quitar «Gestionar admins» al último que lo tiene", () => {
    expect(permissionsChangeError(team, "a1", ["money.pay"], false)).toMatch(/al menos un admin con «Gestionar admins»/);
    expect(permissionsChangeError(team, "a1", [], false)).toMatch(/Gestionar admins/);
    expect(permissionsChangeError(team, "a2", ["money.pay"], false)).toBeNull();
    expect(permissionsChangeError([...team, { id: "a3", admin_permissions: ["admins.manage"] }], "a1", [], false)).toBeNull();
  });

  it("con doble aprobación activa, no se puede dejar sin quien apruebe", () => {
    expect(permissionsChangeError(team, "a2", ["money.pay"], true)).toMatch(/doble aprobación/);
    expect(permissionsChangeError(team, "a2", ["money.pay"], false)).toBeNull();
  });

  it("el usuario tiene que ser un admin activo", () => {
    expect(permissionsChangeError(team, "zz", null, false)).toMatch(/no es un admin activo/);
  });

  it("darse permisos a uno mismo siempre necesita a otra persona (S3-1)", () => {
    expect(permissionsChangeApproval("a2", "a2", ["money.pay"], ["money.pay", "admins.manage"], false)).toBe("self_grant");
    expect(permissionsChangeApproval("a2", "a2", ["money.pay"], null, false)).toBe("self_grant");
    // Pasar de una lista con todo a «todos» también (incluye los permisos futuros).
    expect(permissionsChangeApproval("a2", "a2", ["platform.manage", "money.pay", "money.adjust", "config.edit", "creator.delete", "org.delete", "access.links", "admins.manage"], null, false)).toBe("self_grant");
    // Quitarse permisos a uno mismo, no.
    expect(permissionsChangeApproval("a1", "a1", null, ["admins.manage"], true)).toBeNull();
  });

  it("con doble aprobación, quitar a otro «Gestionar admins», «Pagar cobros» o «Mover dinero» necesita a otra persona (S3-1)", () => {
    expect(permissionsChangeApproval("a1", "a2", null, ["platform.manage"], true)).toBe("remove_sensitive");
    expect(permissionsChangeApproval("a1", "a2", ["money.pay", "admins.manage"], ["money.pay"], true)).toBe("remove_sensitive");
    expect(permissionsChangeApproval("a1", "a2", null, ["platform.manage"], false)).toBeNull();
    // Quitar otros permisos o dar permisos a otra persona se aplica directamente.
    expect(permissionsChangeApproval("a1", "a2", ["money.pay", "config.edit"], ["money.pay"], true)).toBeNull();
    expect(permissionsChangeApproval("a1", "a2", ["money.pay"], null, true)).toBeNull();
  });

  it("aprueba otra persona con «Gestionar admins», nunca quien lo pide", () => {
    const t = [...team, { id: "a3", admin_permissions: ["admins.manage"] }];
    expect(permissionApprovers(t, "a1").map((a) => a.id)).toEqual(["a3"]);
    expect(permissionApprovers(team, "a1")).toEqual([]);
  });

  it("respaldo sin aprobadores: no si otra persona tuvo «Gestionar admins» en las últimas 72 h (S3-1)", () => {
    const now = new Date("2026-11-05T12:00:00Z");
    const log = (object_id: string, hoursAgo: number, from: unknown) => ({ object_id, created_at: new Date(now.getTime() - hoursAgo * 3600_000).toISOString(), details: { changes: { admin_permissions: { from, to: [] } } } });
    expect(hadOtherManagerRecently([log("a2", 10, null)], "a1", now)).toBe(true);
    expect(hadOtherManagerRecently([log("a2", 10, ["admins.manage", "money.pay"])], "a1", now)).toBe(true);
    expect(hadOtherManagerRecently([log("a2", 10, ["money.pay"])], "a1", now)).toBe(false);
    expect(hadOtherManagerRecently([log("a2", 80, null)], "a1", now)).toBe(false);
    // Los cambios de quien pide no cuentan, ni un registro sin cambio de permisos.
    expect(hadOtherManagerRecently([log("a1", 10, null)], "a1", now)).toBe(false);
    expect(hadOtherManagerRecently([{ object_id: "a2", created_at: now.toISOString(), details: {} }], "a1", now)).toBe(false);
  });
});

describe("estados de campaña (canTransition)", () => {
  it("terminada es final", () => {
    for (const to of Object.keys(ADMIN_TRANSITIONS) as CampaignStatus[]) expect(canTransition("finished", to)).toBe(false);
  });

  it("transiciones permitidas y prohibidas", () => {
    expect(canTransition("draft", "pending_approval")).toBe(true);
    expect(canTransition("pending_approval", "approved")).toBe(true);
    expect(canTransition("approved", "active")).toBe(true);
    expect(canTransition("active", "paused")).toBe(true);
    expect(canTransition("paused", "active")).toBe(true);
    expect(canTransition("cancelled", "draft")).toBe(false); // cancelada es final: se duplica
    expect(canTransition("approved", "finished")).toBe(true);
    expect(canTransition("draft", "active")).toBe(false);
    expect(canTransition("pending_review", "approved")).toBe(false); // se publica desde la revisión
    expect(canTransition("active", "draft")).toBe(false);
    expect(canTransition("cancelled", "active")).toBe(false);
  });

  it("ningún estado pasa a sí mismo", () => {
    for (const [from, tos] of Object.entries(ADMIN_TRANSITIONS)) expect(tos).not.toContain(from);
  });
});

describe("premios del ranking (#346)", () => {
  it("trimestre desde su clave y motivo del bonus", () => {
    const q = quarterFromKey("2026-Q3")!;
    expect(q.key).toBe("2026-Q3");
    expect(prizeDescription(q, 1)).toBe("Premio ranking T3 2026 · puesto 1");
    expect(quarterFromKey("2026-Q5")).toBeNull();
  });

  it("importe sugerido por el texto del premio", () => {
    expect(prizeAmountEur("Bono de 150 € y campaña destacada")).toBe(150);
    expect(prizeAmountEur("Bono de 37,5 €")).toBe(37.5);
    expect(prizeAmountEur("Bono de 1.500 €")).toBe(1500);
    expect(prizeAmountEur("Bono de 1.500,50 €")).toBe(1500.5);
    expect(prizeAmountEur("Campaña destacada")).toBeNull();
  });
});
