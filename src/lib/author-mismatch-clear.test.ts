import { beforeEach, describe, expect, it, vi } from "vitest";

/** «No es otra cuenta» (revisión final): el admin quita author_mismatch_at y queda en Actividad con el motivo. */

const VIDEO = "22222222-2222-4222-8222-222222222222";

const state = vi.hoisted(() => ({
  marked: true,
  updates: [] as Record<string, unknown>[],
  filters: [] as string[],
  audits: [] as { action: string; type: string; id: string; details: Record<string, unknown> }[],
  perms: null as string[] | null,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/email", () => ({ sendEmail: async () => undefined, simpleMail: () => ({}) }));
vi.mock("@/lib/env", () => ({ siteUrl: () => "https://ritmya.test" }));
vi.mock("@/lib/rate-limit", () => ({ hitLimit: async () => false }));
vi.mock("@/lib/campaign-settings", () => ({ getCampaignFlow: async () => ({}) }));
vi.mock("@/lib/campaign-flow", () => ({ releaseApprovedVideo: async () => ({ ok: true }) }));
vi.mock("@/lib/db", () => ({ dbErrorMessage: (e: { message: string }) => e.message, toJson: (x: unknown) => x }));
vi.mock("@/lib/audit", () => ({
  audit: async (_actor: string, action: string, type: string, id: string, details: Record<string, unknown>) => {
    state.audits.push({ action, type, id, details });
    return true;
  },
}));
vi.mock("@/lib/auth", () => ({ requireRole: async () => ({ userId: "admin-1", profile: { role: "admin", admin_permissions: state.perms } }) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      update: (row: Record<string, unknown>) => {
        if (table === "campaign_videos") state.updates.push(row);
        const q = {
          eq: (c: string, v: string) => (state.filters.push(`${c}=${v}`), q),
          not: (c: string, op: string, v: null) => (state.filters.push(`${c} ${op} not ${v}`), q),
          select: () => q,
          maybeSingle: async () => ({ data: state.marked ? { campaign_id: "c1", creator_id: "cr1" } : null, error: null }),
        };
        return q;
      },
    }),
  }),
}));

const { clearAuthorMismatch } = await import("@/lib/publication-review");
const { clearAuthorMismatchAdmin } = await import("@/app/app/admin/(plataforma)/campanas/publication-actions");

beforeEach(() => {
  state.marked = true;
  state.updates = [];
  state.filters = [];
  state.audits = [];
  state.perms = null;
});

describe("quitar la marca de «otra cuenta»", () => {
  it("la quita solo si estaba puesta y lo deja en Actividad con el motivo", async () => {
    const r = await clearAuthorMismatch("admin-1", { video_id: VIDEO, note: "Cambió de @ la semana pasada" });
    expect(r.ok).toBe(true);
    expect(state.updates).toEqual([{ author_mismatch_at: null }]);
    expect(state.filters).toContain(`id=${VIDEO}`);
    expect(state.filters.some((f) => f.startsWith("author_mismatch_at is not"))).toBe(true);
    expect(state.audits).toEqual([{ action: "video.author_mismatch_cleared", type: "campaign_video", id: VIDEO, details: { note: "Cambió de @ la semana pasada", campaign_id: "c1", creator_id: "cr1" } }]);
  });

  it("sin marca, no registra nada", async () => {
    state.marked = false;
    const r = await clearAuthorMismatch("admin-1", { video_id: VIDEO, note: "motivo" });
    expect(r).toEqual({ ok: false, error: "Este vídeo no está marcado como de otra cuenta." });
    expect(state.audits).toEqual([]);
  });

  it("pide el motivo", async () => {
    expect((await clearAuthorMismatch("admin-1", { video_id: VIDEO, note: " " })).ok).toBe(false);
    expect(state.updates).toEqual([]);
  });

  it("libera dinero retenido: exige «Mover dinero»", async () => {
    state.perms = ["platform.manage"];
    const r = await clearAuthorMismatchAdmin({ video_id: VIDEO, note: "Cambió de @" });
    expect(r.ok).toBe(false);
    expect(state.updates).toEqual([]);
    state.perms = ["money.adjust"];
    expect((await clearAuthorMismatchAdmin({ video_id: VIDEO, note: "Cambió de @" })).ok).toBe(true);
  });
});
