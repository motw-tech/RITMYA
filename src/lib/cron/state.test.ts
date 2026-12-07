import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { CRON_TASKS, cronMaxGapH, cronProblem, cronState, itemErrors } from "@/lib/cron/state";
import { cronRunsCheck, cronSecretCheck, paymentCheck, sepaCheck } from "@/lib/health-checks";

const NOW = new Date("2026-11-04T12:00:00Z").getTime();
const h = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();

describe("estado de las tareas programadas (#313)", () => {
  it("sin ejecuciones → nunca ejecutada", () => {
    expect(cronState(null, NOW).state).toBe("never");
  });
  it("correcta, con errores por elemento o fallida", () => {
    expect(cronState({ started_at: h(2), finished_at: h(1.9), ok: true, error: null, summary: { errors: 0 } }, NOW).state).toBe("ok");
    expect(cronState({ started_at: h(2), finished_at: h(1.9), ok: true, error: null, summary: { errors: 3 } }, NOW)).toMatchObject({ state: "item_errors" });
    expect(cronState({ started_at: h(2), finished_at: h(1.9), ok: false, error: "boom", summary: null }, NOW)).toEqual({ state: "failed", detail: "boom" });
  });
  it("la conciliación con diferencias no sale como correcta", () => {
    expect(cronState({ started_at: h(2), finished_at: h(1.9), ok: true, error: null, summary: { ok: true, issues: 0 } }, NOW).state).toBe("ok");
    expect(cronState({ started_at: h(2), finished_at: h(1.9), ok: true, error: null, summary: { ok: false, issues: 2 } }, NOW)).toMatchObject({ state: "item_errors" });
  });
  it("sin cerrar: en marcha unos minutos, cortada después", () => {
    expect(cronState({ started_at: h(0.05), finished_at: null, ok: null, error: null, summary: null }, NOW).state).toBe("running");
    expect(cronState({ started_at: h(1), finished_at: null, ok: null, error: null, summary: null }, NOW).state).toBe("unfinished");
  });
  it("más de 26 h sin ejecutarse → sin ejecutar", () => {
    expect(cronState({ started_at: h(30), finished_at: h(29.9), ok: true, error: null, summary: {} }, NOW).state).toBe("late");
  });
  it("«plazos» es horaria: a las 3 h sin ejecutarse ya está parada (L-P6)", () => {
    const run = { started_at: h(4), finished_at: h(3.9), ok: true, error: null, summary: {} };
    expect(cronMaxGapH("plazos")).toBe(3);
    expect(cronMaxGapH("views")).toBe(26);
    expect(cronState(run, NOW, cronMaxGapH("plazos")).state).toBe("late");
    expect(cronState(run, NOW, cronMaxGapH("views")).state).toBe("ok");
    expect(CRON_TASKS.find((t) => t.job === "plazos")?.label).toBe("Plazos y aprobación automática");
  });
  it("lo que está en marcha o bien no es un problema", () => {
    expect(cronProblem("ok")).toBe(false);
    expect(cronProblem("running")).toBe(false);
    expect(cronProblem("late")).toBe(true);
    expect(itemErrors({ errors: "x" })).toBe(0);
  });
});

describe("comprobaciones del sistema (#313)", () => {
  it("CRON_SECRET", () => {
    expect(cronSecretCheck({}).ok).toBe(false);
    expect(cronSecretCheck({ CRON_SECRET: "corto" }).ok).toBe(false);
    expect(cronSecretCheck({ CRON_SECRET: "un-secreto-largo-y-aleatorio" }).ok).toBe(true);
  });
  it("pasarela con claves incompletas ya no falla en silencio", () => {
    expect(paymentCheck({}).ok).toBe(true);
    expect(paymentCheck({ PAYMENT_PROVIDER: "adyen", ADYEN_API_KEY: "k" }).ok).toBe(false);
    expect(paymentCheck({ PAYMENT_PROVIDER: "redsys", REDSYS_MERCHANT_CODE: "1", REDSYS_SECRET_KEY: "s" }).ok).toBe(true);
    expect(paymentCheck({ PAYMENT_PROVIDER: "stripe" }).ok).toBe(false);
  });
  it("SEPA", () => {
    expect(sepaCheck({}).ok).toBe(true);
    expect(sepaCheck({ SEPA_DEBTOR_NAME: "Ritmya SL" }).ok).toBe(false);
    expect(sepaCheck({ SEPA_DEBTOR_NAME: "Ritmya SL", SEPA_DEBTOR_IBAN: "ES00 0000" }).ok).toBe(false);
    expect(sepaCheck({ SEPA_DEBTOR_NAME: "Ritmya SL", SEPA_DEBTOR_IBAN: "ES9121000418450200051332" }).ok).toBe(true);
  });
  it("última ejecución de las tareas", () => {
    expect(cronRunsCheck([{ job: "views", label: "Medición de views", state: "ok", detail: "" }]).ok).toBe(true);
    const bad = cronRunsCheck([{ job: "views", label: "Medición de views", state: "failed", detail: "Apify 500" }]);
    expect(bad.ok).toBe(false);
    expect(bad.detail).toContain("Apify 500");
  });
});
