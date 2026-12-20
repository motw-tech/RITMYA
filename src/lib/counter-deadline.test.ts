import { describe, expect, it } from "vitest";
import { counterDeadline } from "@/lib/campaign-flow-limits";
import { applicationStatusOf } from "@/lib/economics";

describe("contraoferta (UI-2, UI-11)", () => {
  it("la hora límite es decided_at + counter_hours, como el cron", () => {
    expect(counterDeadline("2026-12-18T10:00:00.000Z", 24)).toBe("2026-12-19T10:00:00.000Z");
    expect(counterDeadline(null, 24)).toBeNull();
  });
  it("caducada no sale como «Propuesta retirada»", () => {
    expect(applicationStatusOf({ status: "withdrawn", agreed_cents: null, counter_note: "No respondió a la contraoferta a tiempo" }).label).toBe("Contraoferta caducada");
    expect(applicationStatusOf({ status: "withdrawn", agreed_cents: null, counter_note: null }).label).toBe("Propuesta retirada");
  });
});
