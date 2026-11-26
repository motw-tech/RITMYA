import { describe, expect, it } from "vitest";
import { bonusNotice, BONUS_STATUS } from "@/lib/bonus";
import { countsForDeadline, isOverdue } from "@/lib/campaign-rules";
import { applicationStatusOf, cancellationReason, orgTxLabel } from "@/lib/economics";
import { campaignHandles, PUBLICATION_STATUS, reviewNoticeKey, verifyNotice, videoStage } from "@/lib/publication";
import { formatDateTimeEs } from "@/lib/dates";

/**
 * Casos que cruzan el panel del creador y el de la organización (#356): avisos de la verificación y del bonus,
 * regla única de «fuera de plazo», cuenta de la propuesta, etiquetas y cancelación.
 */

describe("avisos de la verificación de la publicación (#326)", () => {
  it("solo la revisión manual avisa a la organización", () => {
    expect(verifyNotice("review")).toBe("org_review");
    for (const r of ["verified", "failed", "waiting", "skipped", "error"] as const) expect(verifyNotice(r)).toBeNull();
  });
  it("un aviso por enlace pegado: el mismo enlace comprobado en la tarea diaria no repite clave; otro enlace sí", () => {
    const a = reviewNoticeKey("v1", "2026-11-04T10:00:00Z");
    expect(reviewNoticeKey("v1", "2026-11-04T10:00:00Z")).toBe(a);
    expect(reviewNoticeKey("v1", "2026-11-05T10:00:00Z")).not.toBe(a);
  });
});

describe("avisos del bonus (#297, #305)", () => {
  it("avisa al alcanzar el objetivo y al liberarse, no cada día mientras está pendiente", () => {
    expect(bonusNotice({ result: "reached" })).toBe("reached");
    expect(bonusNotice({ result: "granted" })).toBe("granted");
    for (const r of ["pending", "waiting", "waiting_measure", "waiting_publication", "skipped", "missed", "void"]) expect(bonusNotice({ result: r })).toBeNull();
  });
  it("sin saldo, solo la primera vez", () => {
    expect(bonusNotice({ result: "no_balance", first: true })).toBe("no_balance");
    expect(bonusNotice({ result: "no_balance", first: false })).toBeNull();
  });
  it("«granted» es bonus disponible, no cobrado (#352)", () => {
    expect(BONUS_STATUS.granted.label).toBe("Bonus disponible");
  });
});

describe("fuera de plazo: una sola regla (#330)", () => {
  const now = new Date("2026-11-10T12:00:00Z");
  const app = { status: "accepted", deadline_at: "2026-11-09T12:00:00Z" };
  it("con un único borrador rechazado o anulado sigue fuera de plazo (lo ven igual artista y creador)", () => {
    expect(isOverdue(app, [{ status: "rejected" }], now)).toBe(true);
    expect(isOverdue(app, [{ status: "cancelled" }], now)).toBe(true);
    expect([{ status: "rejected" }].some(countsForDeadline)).toBe(false);
  });
  it("un borrador en revisión, con cambios pedidos o aprobado cuenta como entregado", () => {
    for (const st of ["submitted", "changes_requested", "approved", "replaced"]) expect(isOverdue(app, [{ status: st }], now)).toBe(false);
  });
});

describe("cuenta de la propuesta (#328)", () => {
  const accounts = [
    { handle: "grande", link_status: "unlinked" },
    { handle: "Pequena", link_status: "linked" },
  ];
  it("si la propuesta guarda la cuenta, solo vale esa y mientras siga vinculada", () => {
    expect(campaignHandles(accounts, "grande")).toEqual([]);
    expect(campaignHandles([{ handle: "grande", link_status: "linked" }], "@Grande")).toEqual(["grande"]);
  });
  it("propuestas antiguas sin cuenta guardada: cualquier cuenta vinculada", () => {
    expect(campaignHandles(accounts, null)).toEqual(["pequena"]);
  });
});

describe("etiquetas coherentes (#352)", () => {
  it("la etapa del vídeo y el panel de publicación usan la misma etiqueta", () => {
    for (const ps of ["pending", "submitted", "verified", "failed", "removed"] as const) {
      expect(videoStage({ status: "approved", publication_status: ps }).label).toBe(PUBLICATION_STATUS[ps].label);
    }
    expect(videoStage({ status: "approved", publication_status: null }).label).toBe(PUBLICATION_STATUS.pending.label);
  });
  it("movimientos: anulación de cargo, bonus y ajustes de Ritmya", () => {
    expect(orgTxLabel({ kind: "adjustment", amount_cents: 5000, reversal_of: "x" })).toBe("Anulación de cargo");
    expect(orgTxLabel({ kind: "adjustment", amount_cents: 3000, reversal_of: "x" }, "bonus")).toBe("Anulación de premio o bonus");
    expect(orgTxLabel({ kind: "charge", amount_cents: -3000 }, "bonus")).toBe("Premio o bonus");
    expect(orgTxLabel({ kind: "charge", amount_cents: -10000 }, "video")).toBe("Vídeo aprobado");
    expect(orgTxLabel({ kind: "adjustment", amount_cents: 2000, reversal_of: null })).toBe("Añadido por Ritmya");
    expect(orgTxLabel({ kind: "adjustment", amount_cents: -2000 })).toBe("Retirado por Ritmya");
  });
});

describe("campaña cancelada (#349)", () => {
  it("el creador ve «Campaña cancelada» con el motivo, no una baja", () => {
    const app = { status: "removed", agreed_cents: 10000, counter_note: "Campaña cancelada: el artista retira el single" };
    expect(applicationStatusOf(app, "cancelled").label).toBe("Campaña cancelada");
    expect(cancellationReason(app.counter_note)).toBe("el artista retira el single");
    expect(cancellationReason("Campaña cancelada")).toBeNull();
  });
  it("una baja de verdad en una campaña en marcha sigue siendo una baja", () => {
    expect(applicationStatusOf({ status: "removed", agreed_cents: 10000, counter_note: "No entregó" }, "active").label).toBe("Dado de baja");
  });
  it("aceptado sin vídeo al terminar la campaña: «Campaña terminada», no una baja (auditoría 25/11/2026)", () => {
    expect(applicationStatusOf({ status: "removed", agreed_cents: 10000, counter_note: "Campaña terminada sin vídeo entregado" }, "finished").label).toBe("Campaña terminada");
    expect(applicationStatusOf({ status: "removed", agreed_cents: 10000, counter_note: "No entregó" }, "finished").label).toBe("Dado de baja");
  });
});

describe("fechas en hora de Madrid (#331)", () => {
  it("un plazo a las 00:30 de Madrid se pinta igual en los paneles y en el email", () => {
    // 23:30 UTC en invierno = 00:30 del día siguiente en Madrid.
    expect(formatDateTimeEs("2026-11-09T23:30:00Z")).toBe("10/11/26, 0:30");
  });
});
