import { beforeEach, describe, expect, it, vi } from "vitest";

// Revisión final: publicación de otra cuenta descubierta después de aprobarla (A7: dinero retenido con
// author_mismatch_at), TikTok leído con la cuenta vinculada de ahora (L-V1) y publicaciones de fotos sin leer (A1).
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: () => undefined }));

const writes: { table: string; op: string; value: unknown }[] = [];
const rpcCalls: { name: string; args: Record<string, unknown> }[] = [];
let tables: Record<string, unknown> = {};
function query(table: string) {
  const q: Record<string, unknown> = {};
  let op: { op: string; value: unknown } | null = null;
  for (const m of ["select", "in", "eq", "is", "not", "gt", "order", "limit", "or", "range"]) q[m] = () => q;
  for (const m of ["update", "upsert", "insert"])
    q[m] = (value: unknown) => {
      op = { op: m, value };
      return q;
    };
  const result = () => {
    if (op) {
      writes.push({ table, ...op });
      return { data: null, error: null };
    }
    return { data: tables[table] ?? null, error: null };
  };
  q.maybeSingle = async () => {
    const r = result();
    return { ...r, data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data };
  };
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve(result()).then(ok);
  return q;
}
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => query(t),
    rpc: (name: string, args: Record<string, unknown>) => {
      rpcCalls.push({ name, args });
      if (name === "videos_to_measure") return query("videos_to_measure");
      if (name === "verify_publication") return Promise.resolve({ data: { paid: false }, error: null });
      return Promise.resolve({ data: { removed: false }, error: null });
    },
  }),
}));
const fetchPosts = vi.fn(async (_p: string, links: { url: string }[]) => new Map(links.map((l) => [l.url, { found: false }])));
vi.mock("@/lib/scraping/apify-posts", () => ({ anyPostsConfigured: () => true, postsConfigured: () => true, fetchPosts }));
const mails: string[] = [];
vi.mock("@/lib/email", () => ({
  adminRecipients: async () => ["admin@test.local"],
  mailDone: () => true,
  sendEmail: async () => ({ ok: true }),
  sendEmails: async (ms: { title: string }[]) => {
    mails.push(...ms.map((m) => m.title));
    return { sent: ms.length, total: ms.length, skipped: 0 };
  },
  simpleMail: (_to: string, title: string) => ({ title }),
}));
vi.mock("@/lib/campaign-flow", () => ({ notifyPublicationCharge: async () => undefined }));
vi.mock("@/lib/campaign-settings", () => ({ getCampaignFlow: async () => ({ auto_verify: true, publish_grace_hours: 24, bonus_day: 30 }) }));
const onceKeys: string[] = [];
vi.mock("@/lib/cron/run", () => ({
  sendOnce: async (key: string, fn: () => Promise<boolean>) => (onceKeys.push(key), fn()),
  sendEachOnce: async (_key: string, ms: { title: string }[]) => (mails.push(...ms.map((m) => m.title)), true),
}));
vi.mock("@/lib/notify", () => ({ userEmail: async () => null, deliverableEmail: () => null }));
vi.mock("@/lib/db", () => ({ reportError: vi.fn(), toJson: (v: unknown) => v }));

const ID = "7300000000000000001";
beforeEach(() => {
  writes.length = 0;
  rpcCalls.length = 0;
  mails.length = 0;
  onceKeys.length = 0;
  fetchPosts.mockClear();
  tables = {
    campaign_videos: [{ id: "v1", campaign_id: "c1", creator_id: "u1", application_id: "a1", status: "approved", publication_status: "submitted", published_url: `https://www.tiktok.com/@lucia/video/${ID}`, platform: "tiktok", publication_submitted_at: "2026-12-01T10:00:00Z", decided_at: "2026-12-02T10:00:00Z", publish_deadline_at: null }],
    campaigns: { id: "c1", name: "Verano", org_id: "o1", hashtags: [] },
    creator_accounts: [{ creator_id: "u1", handle: "lucia", platform: "tiktok", link_status: "linked", external_user_id: "111" }],
    campaign_applications: { account_handle: null, format: null },
  };
});

describe("verifyPublication después de aprobar (A7)", () => {
  it("de otra cuenta: queda verificada, nota interna y author_mismatch_at para retener el dinero", async () => {
    const { verifyPublication } = await import("@/lib/views");
    fetchPosts.mockImplementationOnce(async (_p, links) => new Map(links.map((l) => [l.url, { found: true, handle: "lucia", authorId: "999", views: 10 }])));
    const r = await verifyPublication("v1");
    expect(r.result).toBe("verified");
    expect(rpcCalls.find((c) => c.name === "verify_publication")?.args.p_ok).toBe(true);
    const mark = writes.find((w) => w.table === "campaign_videos" && w.op === "update" && (w.value as Record<string, unknown>).author_mismatch_at);
    expect(mark).toBeTruthy();
    const note = writes.find((w) => w.table === "publication_admin_notes");
    expect((note?.value as { note: string }).note).toMatch(/otra cuenta.*dinero queda retenido/);
  });
  it("de su cuenta: sin marca", async () => {
    const { verifyPublication } = await import("@/lib/views");
    fetchPosts.mockImplementationOnce(async (_p, links) => new Map(links.map((l) => [l.url, { found: true, handle: "lucia", authorId: "111", views: 10 }])));
    await verifyPublication("v1");
    expect(writes.some((w) => (w.value as Record<string, unknown> | null)?.author_mismatch_at)).toBe(false);
  });
  it("L-V1: si no aparece con el @ del enlace, se lee con la cuenta vinculada de ahora", async () => {
    const { verifyPublication } = await import("@/lib/views");
    tables.creator_accounts = [{ creator_id: "u1", handle: "lucia.music", platform: "tiktok", link_status: "linked", external_user_id: "111" }];
    fetchPosts.mockImplementationOnce(async (_p, links) => new Map(links.map((l) => [l.url, { found: false, error: "Chartex no tenía la cuenta" }])));
    fetchPosts.mockImplementationOnce(async (_p, links) => new Map(links.map((l) => [l.url, { found: true, handle: "lucia.music", authorId: "111", views: 5 }])));
    const r = await verifyPublication("v1");
    expect(fetchPosts.mock.calls[1][1]).toEqual([expect.objectContaining({ handle: "lucia.music", url: `https://www.tiktok.com/@lucia.music/video/${ID}` })]);
    expect(r.result).toBe("verified");
  });
});

describe("measurePublishedVideos", () => {
  it("L-V1: TikTok se mide con la cuenta vinculada de ahora, no con el @ del enlace", async () => {
    const { measurePublishedVideos } = await import("@/lib/views");
    tables.videos_to_measure = [{ id: "v1", published_url: `https://www.tiktok.com/@ana/video/${ID}`, priority: 1 }];
    tables.campaign_videos = [{ id: "v1", creator_id: "u1" }];
    tables.creator_accounts = [{ creator_id: "u1", handle: "ana.music" }];
    await measurePublishedVideos();
    expect(fetchPosts.mock.calls[0][1]).toEqual([expect.objectContaining({ handle: "ana.music", externalId: ID })]);
  });
  it("A1: una publicación de fotos sin leer desde hace días avisa a Ritmya una vez", async () => {
    const { measurePublishedVideos } = await import("@/lib/views");
    const { CHARTEX_PHOTO_MISSING } = await import("@/lib/scraping/chartex-parse");
    // Id de TikTok de hace meses (los primeros 32 bits son la fecha).
    const old = "7300000000000000001";
    tables.videos_to_measure = [{ id: "v1", published_url: `https://www.tiktok.com/@ana/photo/${old}`, priority: 1 }];
    tables.campaign_videos = [{ id: "v1", creator_id: "u1", campaign_id: "c1", published_url: `https://www.tiktok.com/@ana/photo/${old}` }];
    tables.creator_accounts = [{ creator_id: "u1", handle: "ana" }];
    fetchPosts.mockImplementationOnce(async (_p, links) => new Map(links.map((l) => [l.url, { found: false, error: CHARTEX_PHOTO_MISSING }])));
    const r = await measurePublishedVideos();
    expect(r).toMatchObject({ fotos_sin_leer: 1, errors: 0 });
    expect(onceKeys).toContain("photo-unread:v1");
    expect(mails[0]).toMatch(/Publicación de fotos sin views · Verano/);
    expect(rpcCalls.some((c) => c.name === "record_video_metrics")).toBe(false);
  });
});
