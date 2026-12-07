import { beforeEach, describe, expect, it, vi } from "vitest";

// Comprobación de la cuenta al pegar el enlace (A7/AD2 de la revisión del PDF de Joan): por el id del autor, antes de
// que el artista lo revise; si no se puede leer, se acepta.
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ reportError: vi.fn() }));

let accounts: { id: string; handle: string; link_status: string; external_user_id: string | null }[] = [];
const updates: { table: string; patch: unknown; id: unknown }[] = [];
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      let patch: unknown = null;
      let id: unknown = null;
      for (const m of ["select", "is"]) q[m] = () => q;
      q.eq = (col: string, v: unknown) => {
        if (col === "id") id = v;
        return q;
      };
      q.update = (p: unknown) => {
        patch = p;
        return q;
      };
      q.then = (ok: (v: unknown) => unknown) => {
        if (patch) updates.push({ table, patch, id });
        return Promise.resolve({ data: patch ? null : accounts, error: null }).then(ok);
      };
      return q;
    },
  }),
}));

let chartex: Map<string, unknown> = new Map();
let apify: Map<string, unknown> = new Map();
let apifyOn = true;
const fetchTikTokPosts = vi.fn(async () => chartex);
const fetchApifyPosts = vi.fn(async () => apify);
vi.mock("@/lib/scraping/chartex", () => ({ fetchTikTokPosts }));
vi.mock("@/lib/scraping/apify-posts", () => ({ fetchApifyPosts, apifyConfigured: () => apifyOn, postsConfigured: () => true }));

const ID = "7300000000000000001";
const url = (h: string) => `https://www.tiktok.com/@${h}/video/${ID}`;

beforeEach(() => {
  accounts = [{ id: "a1", handle: "lucia", link_status: "linked", external_user_id: "111" }];
  updates.length = 0;
  chartex = new Map();
  apify = new Map();
  apifyOn = true;
  fetchTikTokPosts.mockClear();
  fetchApifyPosts.mockClear();
});

describe("checkPastedLink", () => {
  it("rechaza una publicación de otra cuenta (id del autor distinto) con un mensaje claro", async () => {
    const { checkPastedLink } = await import("@/lib/video-link-author");
    apify = new Map([[url("lucia"), { found: true, handle: "pepe", authorId: "999" }]]);
    const r = await checkPastedLink("u1", { platform: "tiktok", url: url("lucia"), handle: "lucia" }, null);
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/^Esa publicación es de otra cuenta \(@pepe\), no de tu cuenta vinculada \(@lucia\)/) });
  });
  it("acepta la suya: en la lista de su cuenta (Chartex) y con su id", async () => {
    const { checkPastedLink } = await import("@/lib/video-link-author");
    chartex = new Map([[url("lucia"), { found: true, handle: "lucia", authorId: "111" }]]);
    const r = await checkPastedLink("u1", { platform: "tiktok", url: url("lucia"), handle: "lucia" }, null);
    expect(r).toEqual({ ok: true, url: url("lucia"), handle: "lucia", checked: true });
    expect(fetchApifyPosts).not.toHaveBeenCalled();
  });
  it("si no se puede leer (error pasajero), se acepta sin comprobar", async () => {
    const { checkPastedLink } = await import("@/lib/video-link-author");
    chartex = new Map([[url("lucia"), { found: false, error: "Chartex 424" }]]);
    apify = new Map([[url("lucia"), { found: false, error: "Rate limited" }]]);
    expect(await checkPastedLink("u1", { platform: "tiktok", url: url("lucia"), handle: "lucia" }, null)).toEqual({ ok: true, url: url("lucia"), handle: "lucia", checked: false });
    apifyOn = false;
    expect(await checkPastedLink("u1", { platform: "tiktok", url: url("lucia"), handle: "lucia" }, null)).toMatchObject({ ok: true, checked: false });
  });
  it("si la lectura tarda demasiado, se acepta", async () => {
    const { checkPastedLink } = await import("@/lib/video-link-author");
    fetchTikTokPosts.mockImplementationOnce(() => new Promise(() => undefined));
    const r = await checkPastedLink("u1", { platform: "tiktok", url: url("lucia"), handle: "lucia" }, null, { timeoutMs: 50 });
    expect(r).toMatchObject({ ok: true, checked: false });
  });
  it("un enlace de TikTok sin usuario (/embed/, M6) se guarda con el de su cuenta vinculada", async () => {
    const { checkPastedLink } = await import("@/lib/video-link-author");
    chartex = new Map([[url("lucia"), { found: true, handle: "lucia", authorId: "111" }]]);
    const r = await checkPastedLink("u1", { platform: "tiktok", url: `https://www.tiktok.com/embed/v2/${ID}`, handle: null }, null);
    expect(r).toEqual({ ok: true, url: url("lucia"), handle: "lucia", checked: true });
  });
  it("sin id guardado compara el usuario que da la red y completa el id si es suyo", async () => {
    const { checkPastedLink } = await import("@/lib/video-link-author");
    accounts = [{ id: "a1", handle: "lucia", link_status: "linked", external_user_id: null }];
    chartex = new Map([[url("lucia"), { found: true, handle: "lucia", authorId: "111" }]]);
    expect(await checkPastedLink("u1", { platform: "tiktok", url: url("lucia"), handle: "lucia" }, null)).toMatchObject({ ok: true, checked: true });
    expect(updates).toEqual([{ table: "creator_accounts", patch: { external_user_id: "111" }, id: "a1" }]);
  });
  it("sin cuenta vinculada no lee nada (lo rechaza la base de datos)", async () => {
    const { checkPastedLink } = await import("@/lib/video-link-author");
    accounts = [];
    expect(await checkPastedLink("u1", { platform: "tiktok", url: url("lucia"), handle: "lucia" }, null)).toMatchObject({ ok: true, checked: false });
    expect(fetchTikTokPosts).not.toHaveBeenCalled();
  });
});
