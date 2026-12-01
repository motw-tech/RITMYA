import { describe, expect, it, vi } from "vitest";

// Purga de los mensajes de contacto con más de 12 meses (auditoría 01/12/2026).
vi.mock("server-only", () => ({}));
const calls: { table: string; count: unknown; col: string; value: string }[] = [];
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      delete: (opts: unknown) => ({
        lt: async (col: string, value: string) => {
          calls.push({ table, count: opts, col, value });
          return { count: table === "contact_messages" ? 3 : 5, error: null };
        },
      }),
    }),
  }),
}));

describe("purgeOldContactMessages", () => {
  it("borra respuestas y mensajes de hace más de 12 meses y devuelve solo cuántos", async () => {
    const { purgeOldContactMessages } = await import("@/lib/cron/contact-purge");
    const before = Date.now();
    const r = await purgeOldContactMessages();
    expect(r).toEqual({ contact_messages_deleted: 3, contact_replies_deleted: 5 });
    expect(calls.map((c) => c.table)).toEqual(["contact_replies", "contact_messages"]);
    for (const c of calls) {
      expect(c.col).toBe("created_at");
      expect(c.count).toEqual({ count: "exact" });
      const days = (before - Date.parse(c.value)) / 86_400_000;
      expect(days).toBeGreaterThan(364);
      expect(days).toBeLessThan(367);
    }
  });
});
