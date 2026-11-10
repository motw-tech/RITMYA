import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ siteUrl: () => "https://ritmya.test" }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/config", () => ({ getOutreach: async () => ({}) }));
vi.mock("@/lib/email", () => ({ outreachFromStatus: () => ({ ok: true, from: "x", detail: "" }), outreachMail: () => ({}), sendEmail: async () => ({ ok: true }) }));

import { parseCreators, parseFollowing, parseSeedVideos, searchInput } from "@/lib/outreach";

const video = (author: string, extra: Record<string, unknown> = {}) => ({
  webVideoUrl: `https://www.tiktok.com/@${author}/video/7300000000000000001`,
  playCount: 12000,
  authorMeta: { name: author, nickName: "Laura", signature: "Cantante · colabs: laura@gmail.com", fans: 24000, region: "ES" },
  ...extra,
});

describe("parseCreators (autores de los vídeos de una búsqueda)", () => {
  it("agrupa por autor, saca el email de la bio y la media de views", () => {
    const out = parseCreators([video("laura.canta"), video("laura.canta", { playCount: 8000 }), { authorMeta: { name: "Otro", signature: "sin email" }, playCount: 1 }]);
    expect(out).toHaveLength(2);
    const laura = out.find((c) => c.handle === "laura.canta")!;
    expect(laura.email).toBe("laura@gmail.com");
    expect(laura.posts_seen).toBe(2);
    expect(laura.avg_views).toBe(10000);
    expect(laura.followers).toBe(24000);
    expect(out.find((c) => c.handle === "otro")!.email).toBeNull();
  });
});

describe("parseSeedVideos (menciones, hashtags y URLs de una semilla)", () => {
  it("recoge menciones, cuenta hashtags útiles y descarta los genéricos", () => {
    const r = parseSeedVideos([
      video("semilla", { mentions: ["@amiga.1", "amigo_2"], hashtags: [{ name: "fyp" }, { name: "Cantante" }, { name: "cover" }], followDatasetUrl: "https://api.apify.com/v2/datasets/abc123/items" }),
      video("semilla", { detailedMentions: [{ name: "amiga.1" }], hashtags: [{ name: "cantante" }] }),
    ]);
    expect(r.mentions.sort()).toEqual(["amiga.1", "amigo_2"]);
    expect(r.hashtags.get("cantante")).toBe(2);
    expect(r.hashtags.has("fyp")).toBe(false);
    expect(r.urls).toHaveLength(2);
    expect(r.followDatasetUrl).toContain("abc123");
  });
});

describe("parseFollowing", () => {
  it("entiende varios formatos del dataset de seguidos", () => {
    expect(parseFollowing([{ uniqueId: "Uno" }, { user: { unique_id: "dos" } }, { username: "tres" }, { nada: 1 }])).toEqual(["uno", "dos", "tres"]);
  });
});

describe("searchInput", () => {
  it("hashtag sin # y búsqueda de texto en la sección de vídeos", () => {
    expect(searchInput({ kind: "hashtag", query: "#cantante", results_per_run: 50 })).toMatchObject({ hashtags: ["cantante"], resultsPerPage: 50 });
    expect(searchInput({ kind: "keyword", query: "cover acústico", results_per_run: 20 })).toMatchObject({ searchQueries: ["cover acústico"], searchSection: "/video" });
  });
});
