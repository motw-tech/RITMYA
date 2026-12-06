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
vi.mock("@/lib/cron/run", () => ({ sendOnce: async () => true }));
vi.mock("@/lib/notify", () => ({ userEmail: async () => null, deliverableEmail: () => null }));
vi.mock("@/lib/db", () => ({ reportError: vi.fn(), toJson: (v: unknown) => v }));

describe("recheckPublicationsBeforePayout", () => {
  it("apunta la primera lectura fallida, no la segunda seguida", async () => {
    const { recheckPublicationsBeforePayout } = await import("@/lib/views");
    const r = await recheckPublicationsBeforePayout("u1");
    expect(rpcCalls).toEqual([{ name: "record_video_metrics", video: "v2" }]);
    expect(r).toEqual({ checked: 1, missing: 1, restored: 0 });
  });
});
