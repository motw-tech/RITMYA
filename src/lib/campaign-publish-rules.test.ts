import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
import { billingProblemText } from "./campaign-publish-rules";

// A17 de la auditoría de Joan: para publicar, datos fiscales y (factura pagada o contrato).
describe("billingProblemText", () => {
  it("con datos fiscales y pago o contrato se publica", () => {
    expect(billingProblemText({ fiscal: true, paid: true, contract: false }, "admin")).toBeNull();
    expect(billingProblemText({ fiscal: true, paid: false, contract: true }, "org")).toBeNull();
  });
  it("sin datos fiscales no, aunque haya pagado o firmado", () => {
    expect(billingProblemText({ fiscal: false, paid: true, contract: true }, "admin")).toMatch(/datos fiscales/);
    expect(billingProblemText({ fiscal: false, paid: true, contract: false }, "org")).toMatch(/datos fiscales/);
  });
  it("sin pago ni contrato no", () => {
    expect(billingProblemText({ fiscal: true, paid: false, contract: false }, "admin")).toMatch(/contrato/);
    expect(billingProblemText({ fiscal: true, paid: false, contract: false }, "org")).toMatch(/primer pago/);
  });
});
