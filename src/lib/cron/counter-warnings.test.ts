import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ siteUrl: () => "https://ritmya.com" }));
const rpc = vi.fn();
const sendOnce = vi.fn(async (_key: string, send: () => Promise<boolean>) => send());
const sendEmail = vi.fn(async (m: unknown) => ({ ok: !!m }));
const addCreatorNotice = vi.fn(async () => {});
const pushCreatorNotice = vi.fn(async () => {});
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ rpc: (...a: unknown[]) => ({ range: () => rpc(...a) }), from: () => ({ select: () => ({ in: async () => ({ data: [{ id: "c1", name: "Verano" }], error: null }) }) }) }),
}));
vi.mock("@/lib/cron/run", () => ({ sendOnce: (k: string, s: () => Promise<boolean>) => sendOnce(k, s) }));
vi.mock("@/lib/email", () => ({ sendEmail: (m: unknown) => sendEmail(m), mailDone: () => true, simpleMail: (to: string, subject: string, text: string) => ({ to, subject, text, push: { title: subject } }) }));
vi.mock("@/lib/notify", () => ({ userContact: async () => ({ email: "c@x.es", name: "C" }) }));
vi.mock("@/lib/creator-notices", () => ({ addCreatorNotice: (...a: unknown[]) => addCreatorNotice(...(a as [])), pushCreatorNotice: (...a: unknown[]) => pushCreatorNotice(...(a as [])) }));

const { counterWarningMail, warnExpiringCounters } = await import("@/lib/cron/counter-warnings");

// 07/12/2026 a las 10:00 en Madrid (09:00 UTC).
const NOW = Date.parse("2026-12-07T09:00:00Z");

describe("aviso de contraoferta por caducar (L-P2)", () => {
  beforeEach(() => {
    rpc.mockReset();
    sendOnce.mockClear();
    sendEmail.mockClear();
  });

  it("con tiempo: cuánto queda y la hora de Madrid", () => {
    const m = counterWarningMail({ campaign: "Verano", campaignId: "c1", expiresAt: "2026-12-07T09:40:00Z", now: NOW });
    expect(m.subject).toBe("Te queda 1 h · contraoferta de Verano");
    expect(m.text).toContain("antes de las 10:40");
    expect(m.cta.href).toBe("https://ritmya.com/app/creador/campanas/c1");
    expect(counterWarningMail({ campaign: "Verano", campaignId: "c1", expiresAt: "2026-12-07T11:30:00Z", now: NOW }).subject).toBe("Te quedan 3 h · contraoferta de Verano");
    expect(counterWarningMail({ campaign: "Verano", campaignId: "c1", expiresAt: "2026-12-08T07:00:00Z", now: NOW }).text).toContain("antes de mañana a las 08:00");
  });

  it("si la hora ya pasó no dice «te queda 1 h»", () => {
    const m = counterWarningMail({ campaign: "Verano", campaignId: "c1", expiresAt: "2026-12-07T08:55:00Z", now: NOW });
    expect(m.subject).toBe("Plazo terminado · contraoferta de Verano");
    expect(m.text).toContain("terminó a las 09:55");
    expect(m.text).not.toMatch(/te queda/i);
  });

  it("pide counters_expiring con las horas de Parámetros y avisa una vez por contraoferta y caducidad", async () => {
    rpc.mockResolvedValue({ data: [{ id: "a1", campaign_id: "c1", creator_id: "u1", expires_at: "2026-12-07T09:30:00+00:00" }], error: null });
    const r = await warnExpiringCounters({ deadline: Date.now() + 60_000, hours: 2 });
    expect(rpc).toHaveBeenCalledWith("counters_expiring", { p_within_hours: 3 });
    expect(r).toEqual({ counter_warnings: 1, counter_deferred: 0 });
    expect(sendOnce.mock.calls.map((c) => c[0])).toEqual(["counter-expiring:a1:2026-12-07T09:30:00+00:00:push", "counter-expiring:a1:2026-12-07T09:30:00+00:00:creator"]);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("un solo push: el correo sale sin el suyo (LOG-04) y la ventana tiene una hora de margen (LOG-03)", async () => {
    pushCreatorNotice.mockClear();
    rpc.mockResolvedValue({ data: [{ id: "a2", campaign_id: "c1", creator_id: "u1", expires_at: "2026-12-07T09:30:00+00:00" }], error: null });
    await warnExpiringCounters({ deadline: Date.now() + 60_000, hours: 1 });
    expect(rpc).toHaveBeenCalledWith("counters_expiring", { p_within_hours: 2 });
    expect(pushCreatorNotice).toHaveBeenCalledTimes(1);
    expect((sendEmail.mock.calls[0][0] as { push?: unknown }).push).toBeUndefined();
  });

  it("con counter_warn_hours = 0 no hay aviso", async () => {
    expect(await warnExpiringCounters({ deadline: Date.now() + 60_000, hours: 0 })).toEqual({ counter_warnings: 0, counter_deferred: 0 });
    expect(rpc).not.toHaveBeenCalled();
  });
});
