import { beforeEach, describe, expect, it, vi } from "vitest";

/** H1: la fecha del contrato («Contrato firmado el», input type="date") se guarda en la ficha de la organización. */

const ORG = "11111111-1111-4111-8111-111111111111";

const state = vi.hoisted(() => ({
  updates: [] as Record<string, unknown>[],
  before: { id: "11111111-1111-4111-8111-111111111111", name: "Gold", service_pct: 20, status: "active" } as Record<string, unknown>,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: () => undefined }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/server", () => ({ after: () => undefined }));
vi.mock("@/lib/auth", () => ({ requireRole: async () => ({ userId: "admin-1", profile: { role: "admin", admin_permissions: null } }) }));
vi.mock("@/lib/audit", () => ({ audit: async () => undefined }));
vi.mock("@/lib/email", () => ({}));
vi.mock("@/lib/notify", () => ({ notifyOrg: async () => undefined }));
vi.mock("@/lib/admin-users", () => ({}));
vi.mock("@/lib/config", () => ({ getCommissions: async () => ({ artist_pct: 20 }), getInvoiceIssuer: async () => ({}) }));
vi.mock("@/lib/money-ops", () => ({}));
vi.mock("@/lib/db", () => ({
  checked: (_l: string, r: { error: unknown }) => !r.error,
  dbErrorMessage: (e: { message: string }) => e.message,
  logActivity: async () => undefined,
  reportError: async () => undefined,
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.before, error: null }) }) }),
      update: (row: Record<string, unknown>) => {
        if (table === "organizations") state.updates.push(row);
        return { eq: async () => ({ error: null }) };
      },
      upsert: async () => ({ error: null }),
    }),
  }),
}));

import { updateOrganization } from "./actions";

function form(extra: Record<string, string>) {
  const f = new FormData();
  f.set("id", ORG);
  f.set("name", "Gold Music");
  f.set("type", "artist");
  f.set("service_pct", "20");
  for (const [k, v] of Object.entries(extra)) f.set(k, v);
  return f;
}

describe("updateOrganization: fecha del contrato (H1)", () => {
  beforeEach(() => {
    state.updates = [];
  });

  it("guarda una fecha AAAA-MM-DD", async () => {
    const r = await updateOrganization({}, form({ contract_signed_on: "2026-12-01" }));
    expect(r).toEqual({ ok: true });
    expect(state.updates[0]?.contract_signed_on).toBe("2026-12-01");
  });

  it("sin fecha guarda null", async () => {
    const r = await updateOrganization({}, form({ contract_signed_on: "" }));
    expect(r).toEqual({ ok: true });
    expect(state.updates[0]?.contract_signed_on).toBeNull();
  });

  it("rechaza un texto que no es una fecha", async () => {
    const r = await updateOrganization({}, form({ contract_signed_on: "dddd-dd-dd" }));
    expect(r.ok).toBeFalsy();
    expect(state.updates).toHaveLength(0);
  });
});
