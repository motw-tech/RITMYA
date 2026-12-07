import { describe, expect, it, vi } from "vitest";

// Relectura de publicaciones al pedir el cobro (auditoría post-Joan): una lectura fallida más no se apunta si el vídeo
// ya tenía una (la segunda seguida lo marcaría como retirado, y dos clics a «Pedir cobro» no son dos días sin verlo).
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: () => undefined }));

const rpcCalls: { name: string; video: string }[] = [];
const tables: Record<string, unknown[]> = {
  earnings: [{ video_id: "v1" }, { video_id: "v2" }],
  campaign_videos: [
    { id: "v1", published_url: "https://www.instagram.com/reel/AAAAA11111/", publication_status: "verified", missing_checks: 1 },
    { id: "v2", published_url: "https://www.instagram.com/reel/BBBBB22222/", publication_status: "verified", missing_checks: 0 },
  ],
};
function query(table: string) {
  const data = tables[table] ?? [];
  const q: Record<string, unknown> = {};
  for (const m of ["select", "in", "eq", "is", "not", "gt"]) q[m] = () => q;
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data, error: null }).then(ok);
  return q;
}
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => query(t),
    rpc: async (name: string, args: { p_video: string }) => {
      rpcCalls.push({ name, video: args.p_video });
      return { data: { removed: false }, error: null };
    },
  }),
}));
vi.mock("@/lib/scraping/apify-posts", () => ({
  anyPostsConfigured: () => true,
  postsConfigured: () => true,
  // Ninguno de los dos se encuentra en esta lectura.
  fetchPosts: vi.fn(async (_p: string, links: { url: string }[]) => new Map(links.map((l) => [l.url, { found: false }]))),
}));
vi.mock("@/lib/email", () => ({ adminRecipients: async () => [], mailDone: () => true, sendEmail: async () => ({ ok: true }), sendEmails: async () => ({}), simpleMail: () => ({}) }));
vi.mock("@/lib/campaign-flow", () => ({}));
vi.mock("@/lib/campaign-settings", () => ({ getCampaignFlow: async () => ({}) }));
const onceKeys: string[] = [];
vi.mock("@/lib/cron/run", () => ({ sendOnce: async (key: string) => (onceKeys.push(key), true) }));
vi.mock("@/lib/notify", () => ({ userEmail: async () => null, deliverableEmail: () => null }));
vi.mock("@/lib/db", () => ({ reportError: vi.fn(), toJson: (v: unknown) => v }));

describe("recheckPublicationsBeforePayout", () => {
  it("apunta la primera lectura fallida, no la segunda seguida", async () => {
    const { recheckPublicationsBeforePayout } = await import("@/lib/views");
    const r = await recheckPublicationsBeforePayout("u1");
    expect(rpcCalls).toEqual([{ name: "record_video_metrics", video: "v2" }]);
    expect(r).toEqual({ checked: 1, missing: 1, restored: 0, unchecked: 0 });
    expect(onceKeys).toEqual([]);
  });
  it("AD3d: si la lectura falla no retiene nada, pero avisa a Ritmya", async () => {
    const { recheckPublicationsBeforePayout } = await import("@/lib/views");
    const { fetchPosts } = await import("@/lib/scraping/apify-posts");
    vi.mocked(fetchPosts).mockRejectedValueOnce(new Error("Apify caído"));
    rpcCalls.length = 0;
    onceKeys.length = 0;
    const r = await recheckPublicationsBeforePayout("u1");
    expect(rpcCalls).toEqual([]);
    expect(r).toEqual({ checked: 0, missing: 0, restored: 0, unchecked: 2 });
    expect(onceKeys).toEqual([expect.stringMatching(/^payout-recheck-failed:u1:\d{4}-\d{2}-\d{2}$/)]);
  });
  it("AD3d: un error pasajero de un vídeo también se avisa", async () => {
    const { recheckPublicationsBeforePayout } = await import("@/lib/views");
    const { fetchPosts } = await import("@/lib/scraping/apify-posts");
    vi.mocked(fetchPosts).mockImplementationOnce(async (_p, links) => new Map(links.map((l) => [l.url, { found: false, error: "Rate limited" }])));
    onceKeys.length = 0;
    const r = await recheckPublicationsBeforePayout("u1");
    expect(r.unchecked).toBe(2);
    expect(onceKeys).toHaveLength(1);
  });
});
