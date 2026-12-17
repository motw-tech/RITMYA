import { beforeEach, describe, expect, it, vi } from "vitest";

// LOG-09: cada destinatario tiene su reserva; si uno falla, solo ese se reintenta.
vi.mock("server-only", () => ({}));
const notices = new Set<string>();
const table = {
  insert: async (row: { key: string }) => {
    if (notices.has(row.key)) return { error: { code: "23505" } };
    notices.add(row.key);
    return { error: null };
  },
  update: () => ({ eq: (_c: string, key: string) => ({ eq: () => ({ lt: () => ({ select: async () => ({ data: [], error: null }) }) }), then: (r: (v: unknown) => void) => r({ error: null, key }) }) }),
  delete: () => ({ eq: async (_c: string, key: string) => (notices.delete(key), { error: null }) }),
};
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => table }) }));
vi.mock("@/lib/db", () => ({ reportError: () => {}, toJson: (x: unknown) => x }));
const failing = new Set<string>();
const sent: string[] = [];
vi.mock("@/lib/email", () => ({
  sendEmail: async (m: { to: string }) => (sent.push(m.to), failing.has(m.to) ? { ok: false } : { ok: true }),
  mailDone: (r: { ok: boolean }) => r.ok,
}));

const { sendEachOnce } = await import("@/lib/cron/run");
const mail = (to: string) => ({ to, subject: "s", html: "", text: "" });

describe("sendEachOnce", () => {
  beforeEach(() => {
    notices.clear();
    failing.clear();
    sent.length = 0;
  });

  it("solo reintenta a quien falló, y queda hecho cuando han salido todos", async () => {
    failing.add("b@x.es");
    expect(await sendEachOnce("k", [mail("a@x.es"), mail("b@x.es")])).toBe(false);
    expect(sent).toEqual(["a@x.es", "b@x.es"]);
    failing.clear();
    sent.length = 0;
    expect(await sendEachOnce("k", [mail("a@x.es"), mail("b@x.es")])).toBe(true);
    expect(sent).toEqual(["b@x.es"]);
  });

  it("la clave no lleva el email en claro", async () => {
    await sendEachOnce("k", [mail("a@x.es")]);
    expect([...notices].some((k) => k.includes("a@x.es"))).toBe(false);
  });
});
