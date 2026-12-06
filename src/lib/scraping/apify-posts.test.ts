import { describe, expect, it, vi } from "vitest";

// Lectura de vídeos publicados (frente B, B4): un error puntual del actor no es «no encontrado».
vi.mock("server-only", () => ({}));
let items: unknown[] = [];
vi.mock("@/lib/scraping/apify", () => ({ runActor: vi.fn(async () => items) }));
const { fetchTikTokPosts } = vi.hoisted(() => ({ fetchTikTokPosts: vi.fn(async () => new Map()) }));
vi.mock("@/lib/scraping/chartex", () => ({ chartexConfigured: () => true, fetchTikTokPosts }));

const link = (id: string) => ({ platform: "tiktok" as const, url: `https://www.tiktok.com/@lucia/video/${id}`, externalId: id, handle: "lucia" });
const ok = (id: string) => ({ id, webVideoUrl: `https://www.tiktok.com/@lucia/video/${id}`, authorMeta: { name: "lucia" }, playCount: 1000 });

describe("parseItemError", () => {
  it("distingue un vídeo que ya no existe de un fallo puntual", async () => {
    const { parseItemError } = await import("@/lib/scraping/apify-posts");
    expect(parseItemError({ error: "Post not found" })?.gone).toBe(true);
    expect(parseItemError({ error: "This video is private" })?.gone).toBe(true);
    expect(parseItemError({ error: "Request blocked, retry later", url: "https://x/1" })).toEqual({ message: "Request blocked, retry later", gone: false, urls: ["https://x/1"] });
    expect(parseItemError(ok("1"))).toBeNull();
  });
});

describe("fetchPosts", () => {
  it("un error puntual del enlace queda como error, no como «no encontrado»", async () => {
    const { fetchApifyPosts: fetchPosts } = await import("@/lib/scraping/apify-posts");
    items = [ok("1"), { error: "Timeout while loading", url: link("2").url }];
    const r = await fetchPosts("tiktok", [link("1"), link("2"), link("3")]);
    expect(r.get(link("1").url)?.found).toBe(true);
    expect(r.get(link("2").url)).toEqual({ found: false, error: "Timeout while loading" });
    // Sin error para él: sí es «no encontrado».
    expect(r.get(link("3").url)).toEqual({ found: false });
  });
  it("un error que no dice de qué enlace es no deja ningún enlace como «no encontrado»", async () => {
    const { fetchApifyPosts: fetchPosts } = await import("@/lib/scraping/apify-posts");
    items = [ok("1"), { error: "Rate limited" }];
    const r = await fetchPosts("tiktok", [link("1"), link("2")]);
    expect(r.get(link("2").url)).toEqual({ found: false, error: "Rate limited" });
  });
  it("si el actor dice que el vídeo no existe, es «no encontrado»", async () => {
    const { fetchApifyPosts: fetchPosts } = await import("@/lib/scraping/apify-posts");
    items = [{ error: "Video not found", url: link("2").url }];
    const r = await fetchPosts("tiktok", [link("2")]);
    expect(r.get(link("2").url)).toEqual({ found: false });
  });
  it("un lote de varios enlaces sin ningún dato es un fallo de la lectura, no «no encontrado» (auditoría 14/11/2026)", async () => {
    const { fetchApifyPosts: fetchPosts } = await import("@/lib/scraping/apify-posts");
    items = [];
    const r = await fetchPosts("tiktok", [link("1"), link("2")]);
    expect(r.get(link("1").url)?.error).toBeTruthy();
    expect(r.get(link("2").url)?.error).toBeTruthy();
  });
  it("con un solo enlace, una lectura vacía también es un fallo (auditoría post-Joan)", async () => {
    const { fetchApifyPosts: fetchPosts } = await import("@/lib/scraping/apify-posts");
    items = [];
    const r = await fetchPosts("tiktok", [link("1")]);
    expect(r.get(link("1").url)).toEqual({ found: false, error: "La lectura no devolvió el vídeo." });
  });
});

describe("fetchPosts por red", () => {
  it("TikTok va por Chartex (15/11/2026), no por Apify", async () => {
    const { fetchPosts } = await import("@/lib/scraping/apify-posts");
    const { runActor } = await import("@/lib/scraping/apify");
    vi.mocked(runActor).mockClear();
    await fetchPosts("tiktok", [link("1")]);
    expect(fetchTikTokPosts).toHaveBeenCalledTimes(1);
    expect(runActor).not.toHaveBeenCalled();
  });
  it("pasa a Chartex el tiempo que deja la tarea programada (auditoría 01/12/2026)", async () => {
    const { fetchPosts } = await import("@/lib/scraping/apify-posts");
    fetchTikTokPosts.mockClear();
    await fetchPosts("tiktok", [link("1")], { maxSecs: 42 });
    expect(fetchTikTokPosts).toHaveBeenCalledWith([link("1")], { maxSecs: 42 });
  });
});
