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
    // Sin datos ni error para él en un lote (L-V3): fallo pasajero, no «no encontrado».
    expect(r.get(link("3").url)).toEqual({ found: false, error: "La lectura no devolvió este enlace." });
  });
  it("M7: «unavailable», «restricted» o un 404 suelto son fallos pasajeros; «deleted» o «private», no encontrado", async () => {
    const { parseItemError } = await import("@/lib/scraping/apify-posts");
    for (const e of ["Service Unavailable", "This content is temporarily unavailable", "restricted_page", "HTTP 404"]) expect(parseItemError({ error: e })?.gone).toBe(false);
    for (const e of ["Post was deleted", "Video removed", "Page does not exist", "This account is private", "No longer available"]) expect(parseItemError({ error: e })?.gone).toBe(true);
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

describe("vídeo de TikTok que Chartex no devuelve (08/12/2026)", () => {
  const missing = async () => (await import("@/lib/scraping/chartex-parse")).CHARTEX_VIDEO_MISSING;
  it("si Apify lo lee por la URL, sigue publicado con sus views", async () => {
    const { fetchPosts } = await import("@/lib/scraping/apify-posts");
    fetchTikTokPosts.mockResolvedValueOnce(new Map([[link("7").url, { found: false, error: await missing() }]]) as never);
    vi.stubEnv("APIFY_TOKEN", "x");
    items = [ok("7")];
    const r = await fetchPosts("tiktok", [link("7")]);
    vi.unstubAllEnvs();
    expect(r.get(link("7").url)).toMatchObject({ found: true, views: 1000 });
  });
  it("solo es «no encontrado» si TikTok dice que ya no existe", async () => {
    const { fetchPosts } = await import("@/lib/scraping/apify-posts");
    fetchTikTokPosts.mockResolvedValueOnce(new Map([[link("7").url, { found: false, error: await missing() }]]) as never);
    vi.stubEnv("APIFY_TOKEN", "x");
    items = [{ error: "Video was deleted", url: link("7").url }];
    const r = await fetchPosts("tiktok", [link("7")]);
    vi.unstubAllEnvs();
    expect(r.get(link("7").url)).toEqual({ found: false });
  });
  it("si Apify no lo lee (lectura vacía o bloqueo), se queda el error: nunca «retirado»", async () => {
    const { fetchPosts } = await import("@/lib/scraping/apify-posts");
    for (const read of [[], [{ error: "Request blocked", url: link("7").url }]]) {
      fetchTikTokPosts.mockResolvedValueOnce(new Map([[link("7").url, { found: false, error: await missing() }]]) as never);
      vi.stubEnv("APIFY_TOKEN", "x");
      items = read;
      const r = await fetchPosts("tiktok", [link("7")]);
      vi.unstubAllEnvs();
      expect(r.get(link("7").url)).toEqual({ found: false, error: await missing() });
    }
  });
  it("sin APIFY_TOKEN se queda el error de Chartex", async () => {
    const { fetchPosts } = await import("@/lib/scraping/apify-posts");
    fetchTikTokPosts.mockResolvedValueOnce(new Map([[link("7").url, { found: false, error: await missing() }]]) as never);
    vi.stubEnv("APIFY_TOKEN", "");
    const r = await fetchPosts("tiktok", [link("7")]);
    vi.unstubAllEnvs();
    expect(r.get(link("7").url)).toEqual({ found: false, error: await missing() });
  });
});

describe("fetchPosts por red", () => {
  it("TikTok va por Chartex (15/11/2026), no por Apify", async () => {
    fetchTikTokPosts.mockClear();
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
  it("A1: una publicación de fotos que Chartex no lista se lee con Apify por la URL", async () => {
    const { fetchPosts } = await import("@/lib/scraping/apify-posts");
    const { CHARTEX_PHOTO_MISSING } = await import("@/lib/scraping/chartex-parse");
    const { runActor } = await import("@/lib/scraping/apify");
    const photo = { ...link("9"), url: "https://www.tiktok.com/@lucia/photo/9", kind: "photo" as const };
    fetchTikTokPosts.mockResolvedValueOnce(new Map([[photo.url, { found: false, error: CHARTEX_PHOTO_MISSING }]]) as never);
    vi.mocked(runActor).mockClear();
    vi.stubEnv("APIFY_TOKEN", "x");
    items = [{ ...ok("9"), webVideoUrl: photo.url, authorMeta: { name: "lucia", id: "55" } }];
    const r = await fetchPosts("tiktok", [photo]);
    vi.unstubAllEnvs();
    expect(runActor).toHaveBeenCalledTimes(1);
    expect(r.get(photo.url)).toMatchObject({ found: true, views: 1000, authorId: "55" });
  });
  it("A1: sin APIFY_TOKEN se queda el error de Chartex (fallo pasajero)", async () => {
    const { fetchPosts } = await import("@/lib/scraping/apify-posts");
    const { CHARTEX_PHOTO_MISSING } = await import("@/lib/scraping/chartex-parse");
    const photo = { ...link("9"), kind: "photo" as const };
    fetchTikTokPosts.mockResolvedValueOnce(new Map([[photo.url, { found: false, error: CHARTEX_PHOTO_MISSING }]]) as never);
    vi.stubEnv("APIFY_TOKEN", "");
    const r = await fetchPosts("tiktok", [photo]);
    vi.unstubAllEnvs();
    expect(r.get(photo.url)).toEqual({ found: false, error: CHARTEX_PHOTO_MISSING });
  });
});
