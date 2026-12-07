import { describe, expect, it } from "vitest";
import { acceptBudgetProblem, campaignOpenForCreators, canRequestChanges } from "@/lib/campaign-rules";
import { canFinishCampaign, canTransition } from "@/lib/campaign-transitions";
import { applicationStatusOf } from "@/lib/economics";
import { briefProblem, MIN_BRIEF } from "@/lib/campaign-form";

describe("aceptar propuestas (F1)", () => {
  it("con la fecha de fin pasada ya no entran creadores", () => {
    expect(campaignOpenForCreators("active", "2026-11-03", "2026-11-04")).toMatch(/terminó el 03\/11\/2026/);
    expect(campaignOpenForCreators("active", "2026-11-04", "2026-11-04")).toBeNull();
    expect(campaignOpenForCreators("active")).toBeNull();
  });
  it("no se acepta un precio que no cabe en la bolsa libre", () => {
    expect(acceptBudgetProblem(4000, 5000)).toMatch(/No cabe en el presupuesto libre/);
    expect(acceptBudgetProblem(5000, 5000)).toBeNull();
    expect(acceptBudgetProblem(null, 5000)).toBeNull(); // sin bolsa
  });
});

describe("pedir cambios (F5)", () => {
  it("solo si el creador puede reenviar", () => {
    expect(canRequestChanges("submitted", { status: "active", end_date: null }, "2026-11-04")).toBeNull();
    expect(canRequestChanges("submitted", { status: "finished" })).toMatch(/ya no admite subidas/);
    expect(canRequestChanges("submitted", { status: "cancelled" })).not.toBeNull();
    expect(canRequestChanges("submitted", { status: "active", end_date: "2026-11-01" }, "2026-11-04")).not.toBeNull();
    expect(canRequestChanges("submitted", { status: "paused" })).toBeNull(); // la pausa es temporal
  });
});

describe("terminar y cancelar (F3, F6)", () => {
  it("la organización termina una campaña publicada", () => {
    expect(canFinishCampaign("active")).toBeNull();
    expect(canFinishCampaign("approved")).toBeNull();
    expect(canFinishCampaign("paused")).toBeNull();
    expect(canFinishCampaign("finished")).not.toBeNull();
    expect(canFinishCampaign("pending_review")).not.toBeNull();
  });
  it("una cancelada no vuelve a borrador", () => {
    expect(canTransition("cancelled", "draft")).toBe(false);
    expect(canTransition("approved", "finished")).toBe(true);
  });
  it("el creador ve «Campaña terminada», no «Rechazado» (F11)", () => {
    expect(applicationStatusOf({ status: "rejected", agreed_cents: null, counter_note: "Campaña terminada" }, "finished").label).toBe("Campaña terminada");
    expect(applicationStatusOf({ status: "rejected", agreed_cents: null, counter_note: "No encaja" }, "finished").label).not.toBe("Campaña terminada");
  });
});

describe("brief obligatorio (F12)", () => {
  it(`mínimo ${MIN_BRIEF} caracteres`, () => {
    expect(briefProblem(null)).not.toBeNull();
    expect(briefProblem("   corto   ")).not.toBeNull();
    expect(briefProblem("Baila el estribillo con tu mejor paso")).toBeNull();
  });
});
