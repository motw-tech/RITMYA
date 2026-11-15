import { describe, expect, it } from "vitest";
import { paymentDue, recentStrikes, uploadState } from "@/lib/creator/rules";

describe("subir vídeos: misma regla en la ficha, Mis vídeos y Te toca (D1-4)", () => {
  const camp = { status: "active", budget_cents: 10000 };
  const app = { status: "accepted", agreed_cents: 3000 };

  it("dentro, en marcha, aprobado y con bolsa: puede subir", () => {
    expect(uploadState(camp, "abierta", 5000, app, true)).toEqual({ isIn: true, canUpload: true, budgetShort: false });
  });
  it("campaña terminada por fecha: no puede subir", () => {
    expect(uploadState(camp, "terminada", 5000, app, true).canUpload).toBe(false);
  });
  it("campaña llena o sin bolsa para otros sigue admitiendo a los que ya están dentro", () => {
    expect(uploadState(camp, "llena", 5000, app, true).canUpload).toBe(true);
  });
  it("su precio está reservado: aunque lo libre sea 0 (bolsa llena de reservas) puede enviar el suyo", () => {
    expect(uploadState(camp, "abierta", 2000, app, true).budgetShort).toBe(false);
    expect(uploadState(camp, "sin_bolsa", 0, app, true).budgetShort).toBe(false);
  });
  it("con un vídeo ya enviado su reserva ya no existe: lo libre tiene que cubrir otro", () => {
    expect(uploadState(camp, "abierta", 2000, app, true, false).budgetShort).toBe(true);
    expect(uploadState(camp, "abierta", 5000, app, true, false).budgetShort).toBe(false);
  });
  it("solo con la bolsa por debajo de lo comprometido (libre negativo, p. ej. tras bajarla) es corta", () => {
    expect(uploadState(camp, "sin_bolsa", -1000, app, true).budgetShort).toBe(true);
  });
  it("sin bolsa definida nunca es corta", () => {
    expect(uploadState({ status: "active", budget_cents: null }, "abierta", null, app, true).budgetShort).toBe(false);
  });
  it("pausada, fuera de la campaña o perfil sin aprobar: no", () => {
    expect(uploadState({ ...camp, status: "paused" }, "cerrada", 5000, app, true).canUpload).toBe(false);
    expect(uploadState(camp, "abierta", 5000, { ...app, status: "removed" }, true).canUpload).toBe(false);
    expect(uploadState(camp, "abierta", 5000, app, false).canUpload).toBe(false);
  });
});

describe("avisos: solo cuentan los de 90 días (D1-5)", () => {
  it("descarta los antiguos y mantiene el orden", () => {
    const now = new Date("2026-11-04T12:00:00Z");
    const s = [
      { id: 1, created_at: "2026-11-01T00:00:00Z" },
      { id: 2, created_at: "2026-08-10T00:00:00Z" },
      { id: 3, created_at: "2026-07-01T00:00:00Z" },
    ];
    expect(recentStrikes(s, now).map((x) => x.id)).toEqual([1, 2]);
  });
});

describe("plazo de pago de la factura (D1-6)", () => {
  it("cuenta desde invoice_received_at aunque updated_at cambie", () => {
    expect(paymentDue({ status: "invoice_received", updated_at: "2026-11-20T00:00:00.000Z", invoice_received_at: "2026-11-01T00:00:00.000Z" })).toBe("2026-11-16T00:00:00.000Z");
  });
  it("sin esa fecha usa updated_at; sin factura no hay plazo", () => {
    expect(paymentDue({ status: "invoice_received", updated_at: "2026-11-01T00:00:00.000Z", invoice_received_at: null })).toBe("2026-11-16T00:00:00.000Z");
    expect(paymentDue({ status: "requested", updated_at: "2026-11-01T00:00:00.000Z", invoice_received_at: null })).toBeNull();
  });
});
