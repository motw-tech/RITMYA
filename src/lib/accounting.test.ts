import { describe, expect, it } from "vitest";
import { accountingTotals, monthLabel, parseAccounting, ritmyaCosts, ritmyaIncome } from "@/lib/accounting";

describe("contabilidad", () => {
  const raw = {
    months: [
      { month: "2026-10", deposits: "0", service: 0, margin: 0, result: 0 },
      { month: "2026-11", deposits: 300000, refunds: 0, service: 60000, margin: 1505, service_fees: 0, payout_fees: 1129, creators_paid: 13926, ritmya_costs: 5000, manual_income: 0, manual_expense: 2000, result: 55634 },
    ],
    orgs_balance: "223440",
    creators_owed: 5000,
    payouts_open: 5000,
  };
  it("lee el JSON de la base de datos con números", () => {
    const s = parseAccounting(raw);
    expect(s.months).toHaveLength(2);
    expect(s.months[0].deposits).toBe(0);
    expect(s.months[1].payout_fees).toBe(1129);
    expect(s.orgs_balance).toBe(223440);
  });
  it("suma los meses y calcula ingresos y gastos de Ritmya", () => {
    const t = accountingTotals(parseAccounting(raw).months);
    expect(t.deposits).toBe(300000);
    expect(ritmyaIncome(t)).toBe(60000 + 1505 + 1129);
    expect(ritmyaCosts(t)).toBe(7000);
    expect(ritmyaIncome(t) - ritmyaCosts(t)).toBe(t.result);
  });
  it("nombra los meses en español", () => {
    expect(monthLabel("2026-11")).toBe("noviembre 2026");
  });
  it("sin datos, todo a cero", () => {
    expect(parseAccounting(null)).toEqual({ months: [], orgs_balance: 0, creators_owed: 0, payouts_open: 0 });
  });
});
