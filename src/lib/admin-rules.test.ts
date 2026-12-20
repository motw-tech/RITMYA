import { describe, expect, it } from "vitest";
import { hasPermission, permissionError } from "@/lib/admin-permissions";
import * as rules from "@/lib/admin-rules";
import { APPROVAL_PERMISSION, approvalBlocker, cancelBlocker, permissionApprovers, permissionsChangeApproval, permissionsChangeError, revokeAdminError } from "@/lib/admin-rules";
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

  it("sin doble aprobación (AD9): no queda umbral ni reglas de aprobadores", () => {
    for (const gone of ["needsDualApproval", "dualApprovalTeamError", "dualApprovalChangeNeedsApproval", "revokeAdminNeedsApproval", "hadOtherManagerRecently"]) expect(gone in rules).toBe(false);
  });

  it("solo quien la pidió la retira, mientras está pendiente", () => {
    expect(cancelBlocker({ status: "pending", requested_by: "a1" }, "a1")).toBeNull();
    expect(cancelBlocker({ status: "pending", requested_by: "a1" }, "a2")).toMatch(/Solo quien la pidió/);
    expect(cancelBlocker({ status: "approved", requested_by: "a1" }, "a1")).toMatch(/ya no está pendiente/);
  });

});

describe("gestión de admins", () => {
  const team = [
    { id: "a1", admin_permissions: null },
    { id: "a2", admin_permissions: ["money.pay", "money.adjust"] },
  ];

  it("revocar un admin: no a uno mismo ni al último con «Gestionar admins»", () => {
    expect(revokeAdminError(team, "a1", "a1")).toMatch(/a ti mismo/);
    expect(revokeAdminError(team, "a2", "a1")).toMatch(/al menos un admin con «Gestionar admins»/);
    expect(revokeAdminError(team, "a1", "a2")).toBeNull();
    expect(revokeAdminError(team, "a1", "a9")).toMatch(/no es un admin activo/);
  });

  it("no se puede quitar «Gestionar admins» al último que lo tiene", () => {
    expect(permissionsChangeError(team, "a1", ["money.pay"])).toMatch(/al menos un admin con «Gestionar admins»/);
    expect(permissionsChangeError(team, "a1", [])).toMatch(/Gestionar admins/);
    expect(permissionsChangeError(team, "a2", ["money.pay"])).toBeNull();
    expect(permissionsChangeError([...team, { id: "a3", admin_permissions: ["admins.manage"] }], "a1", [])).toBeNull();
  });

  it("el usuario tiene que ser un admin activo", () => {
    expect(permissionsChangeError(team, "zz", null)).toMatch(/no es un admin activo/);
  });

  it("darse permisos a uno mismo siempre necesita a otra persona (S3-1)", () => {
    expect(permissionsChangeApproval("a2", "a2", ["money.pay"], ["money.pay", "admins.manage"])).toBe("self_grant");
    expect(permissionsChangeApproval("a2", "a2", ["money.pay"], null)).toBe("self_grant");
    // Pasar de una lista con todo a «todos» también (incluye los permisos futuros).
    expect(permissionsChangeApproval("a2", "a2", ["platform.manage", "money.pay", "money.adjust", "config.edit", "creator.delete", "org.delete", "access.links", "admins.manage"], null)).toBe("self_grant");
    // Quitarse permisos a uno mismo, no.
    expect(permissionsChangeApproval("a1", "a1", null, ["admins.manage"])).toBeNull();
  });

  it("cambiar los permisos de otra persona se aplica directamente (sin doble aprobación, AD9)", () => {
    expect(permissionsChangeApproval("a1", "a2", null, ["platform.manage"])).toBeNull();
    expect(permissionsChangeApproval("a1", "a2", ["money.pay", "admins.manage"], ["money.pay"])).toBeNull();
    // Quitar otros permisos o dar permisos a otra persona se aplica directamente.
    expect(permissionsChangeApproval("a1", "a2", ["money.pay", "config.edit"], ["money.pay"])).toBeNull();
    expect(permissionsChangeApproval("a1", "a2", ["money.pay"], null)).toBeNull();
  });

  it("aprueba otra persona con «Gestionar admins», nunca quien lo pide", () => {
    const t = [...team, { id: "a3", admin_permissions: ["admins.manage"] }];
    expect(permissionApprovers(t, "a1").map((a) => a.id)).toEqual(["a3"]);
    expect(permissionApprovers(team, "a1")).toEqual([]);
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

describe("SEC-3: no se dan permisos que uno no tiene", () => {
  it("un admin parcial no da «todos» ni permisos que no tiene", async () => {
    const { grantBeyondOwnError } = await import("@/lib/admin-rules");
    expect(grantBeyondOwnError(["admins.manage"], [], null)).toMatch(/todos los permisos/);
    expect(grantBeyondOwnError(["admins.manage"], [], ["money.adjust"])).toMatch(/que tú tienes/);
    expect(grantBeyondOwnError(["admins.manage", "money.adjust"], [], ["money.adjust"])).toBeNull();
    expect(grantBeyondOwnError(["admins.manage"], ["money.adjust"], ["money.adjust", "admins.manage"])).toBeNull();
    expect(grantBeyondOwnError(null, [], null)).toBeNull();
  });
  it("solo quien los tiene todos degrada o revoca a otro con todos", async () => {
    const { fullAdminChangeError } = await import("@/lib/admin-rules");
    expect(fullAdminChangeError(["admins.manage"], null, [])).toMatch(/quitárselos/);
    expect(fullAdminChangeError(["admins.manage"], null, "revoke")).toMatch(/revocar/);
    expect(fullAdminChangeError(null, null, "revoke")).toBeNull();
    expect(fullAdminChangeError(["admins.manage"], [], "revoke")).toBeNull();
  });
});
