import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ reportError: vi.fn() }));

/** campaign_service: c1 con el 20 % guardado; c2 sin fila (campaña sin % guardado). */
const rows = [{ campaign_id: "c1", service_pct: 20 }];
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      let ids: string[] = [];
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.in = (_c: string, v: string[]) => ((ids = v), q);
      q.eq = (_c: string, v: string) => ((ids = [v]), q);
      const err = () => (ids.includes("err") ? { message: "caída" } : null);
      q.maybeSingle = async () => ({ data: err() ? null : rows.find((r) => ids.includes(r.campaign_id)) ?? null, error: err() });
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: err() ? null : rows.filter((r) => ids.includes(r.campaign_id)), error: err() }).then(ok);
      return q;
    },
  }),
}));

import { campaignServicePct, campaignServicePcts } from "@/lib/campaign-service";

describe("% de servicio por campaña (auditoría 05/12/2026, AD10)", () => {
  it("usa el % guardado de la campaña aunque la organización tenga otro", async () => {
    expect(await campaignServicePct("c1", 25)).toBe(20);
  });

  it("sin % guardado, el de la organización (número o función)", async () => {
    expect(await campaignServicePct("c2", 25)).toBe(25);
    expect(await campaignServicePct("c2", async () => 30)).toBe(30);
    expect(await campaignServicePct("c2", null)).toBe(0);
  });

  it("varias campañas: cada una con el suyo y las que no tienen, con el de su organización", async () => {
    const m = await campaignServicePcts([{ id: "c1", org_id: "o1" }, { id: "c2", org_id: "o2" }], (org) => (org === "o2" ? 10 : 99));
    expect(m.get("c1")).toBe(20);
    expect(m.get("c2")).toBe(10);
  });

  it("L-D3: si no se puede leer el % de la campaña, falla en vez de usar el de la organización (cobraría otro %)", async () => {
    await expect(campaignServicePct("err", 25)).rejects.toThrow();
    await expect(campaignServicePcts([{ id: "err", org_id: "o1" }], () => 25)).rejects.toThrow();
  });
});
