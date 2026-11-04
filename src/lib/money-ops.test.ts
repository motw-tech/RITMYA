import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * decideApproval (#325): con una base de datos simulada en memoria, que reproduce el «update … where status =
 * 'pending'» con el que se reclama la petición. Dos aprobaciones simultáneas ejecutan la operación una sola vez y
 * nadie aprueba su propia petición.
 */

type Row = { id: string; kind: string; status: string; requested_by: string; payload: Record<string, unknown>; amount_cents: number; summary: string };
const db = { approvals: new Map<string, Row>(), rpcCalls: [] as string[] };

function approvalsTable() {
  return {
    select: () => ({
      eq: (_c: string, id: string) => ({ maybeSingle: async () => ({ data: db.approvals.get(id) ? { ...db.approvals.get(id)! } : null, error: null }) }),
    }),
    update: (patch: Partial<Row>) => {
      const filters: [string, unknown][] = [];
      const run = async () => {
        // Simula la latencia de la red para que dos llamadas se intercalen.
        await new Promise((r) => setTimeout(r, 5));
        const hits = [...db.approvals.values()].filter((r) => filters.every(([k, v]) => (r as Record<string, unknown>)[k] === v));
        for (const h of hits) Object.assign(h, patch);
        return { data: hits.map((h) => ({ id: h.id })), error: null };
      };
      const chain = {
        eq: (k: string, v: unknown) => {
          filters.push([k, v]);
          return chain;
        },
        select: () => run(),
        then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => run().then(res, rej),
      };
      return chain;
    },
  };
}

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => true) }));
vi.mock("@/lib/config-write", () => ({ saveConfig: vi.fn() }));
vi.mock("@/lib/notify", () => ({ userContact: vi.fn(async () => ({ email: null, name: "x" })) }));
vi.mock("@/lib/email", () => ({ mailInfo: vi.fn(), sendEmail: vi.fn(), simpleMail: vi.fn() }));
vi.mock("@/lib/payments/adyen-payouts", () => ({ AdyenRejectedError: class extends Error {}, adyenPayoutsConfig: () => null, startAdyenPayout: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => {
      if (t !== "money_approvals") throw new Error(`tabla inesperada ${t}`);
      return approvalsTable();
    },
    rpc: async (fn: string) => {
      db.rpcCalls.push(fn);
      return { data: { referral: null, charged_org: false, duplicate: false }, error: null };
    },
  }),
}));

const { decideApproval } = await import("@/lib/money-ops");

const approver = (userId: string, perms: string[] | null = null) => ({ userId, profile: { id: userId, role: "admin", admin_permissions: perms } as never });

beforeEach(() => {
  db.approvals.clear();
  db.rpcCalls.length = 0;
  db.approvals.set("p1", { id: "p1", kind: "earning", status: "pending", requested_by: "a1", payload: { creator_id: "c1", kind: "bonus", cents: 500_000, status: "available" }, amount_cents: 500_000, summary: "Bonus" });
});

describe("decideApproval", () => {
  it("no se aprueba la propia petición", async () => {
    const r = await decideApproval(approver("a1"), "p1", "approve");
    expect(r.error).toMatch(/propia petición/);
    expect(db.rpcCalls).toHaveLength(0);
    expect(db.approvals.get("p1")!.status).toBe("pending");
  });

  it("se exige el permiso del tipo", async () => {
    const r = await decideApproval(approver("a2", ["money.pay"]), "p1", "approve");
    expect(r.error).toMatch(/No tienes permiso/);
    expect(db.rpcCalls).toHaveLength(0);
  });

  it("dos aprobaciones simultáneas ejecutan la operación una sola vez", async () => {
    const [r1, r2] = await Promise.all([decideApproval(approver("a2"), "p1", "approve"), decideApproval(approver("a3"), "p1", "approve")]);
    expect([r1, r2].filter((r) => r.ok)).toHaveLength(1);
    expect([r1, r2].find((r) => r.error)?.error).toMatch(/acaba de decidir/);
    expect(db.rpcCalls).toEqual(["add_earning_once"]);
    expect(db.approvals.get("p1")!.status).toBe("approved");
  });

  it("rechazar no mueve dinero", async () => {
    const r = await decideApproval(approver("a2"), "p1", "reject", "no");
    expect(r.ok).toBe(true);
    expect(db.rpcCalls).toHaveLength(0);
    expect(db.approvals.get("p1")!.status).toBe("rejected");
  });
});
