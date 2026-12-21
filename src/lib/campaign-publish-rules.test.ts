import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
import { billingProblemText } from "./campaign-publish-rules";

// Pregunta 4 de Codex (21/12/2026): para publicar no hace falta pago previo ni contrato; los datos fiscales, a los 7
// días del alta.
describe("billingProblemText", () => {
  it("con datos fiscales se publica", () => {
    expect(billingProblemText({ fiscal: true, fiscal_overdue: false }, "admin")).toBeNull();
  });
  it("sin datos fiscales, dentro de los 7 días, también", () => {
    expect(billingProblemText({ fiscal: false, fiscal_overdue: false }, "org")).toBeNull();
  });
  it("sin datos fiscales y con el plazo vencido, no", () => {
    expect(billingProblemText({ fiscal: false, fiscal_overdue: true }, "admin")).toMatch(/datos fiscales/);
    expect(billingProblemText({ fiscal: false, fiscal_overdue: true }, "org")).toMatch(/datos fiscales/);
  });
});
