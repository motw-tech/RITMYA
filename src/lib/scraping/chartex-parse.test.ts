import { afterEach, describe, expect, it, vi } from "vitest";
import {
  chartexItems,
  chartexRefreshFollowers,
  chartexVideoToPost,
  chartexVideoToRaw,
  dateWindow,
  hashtagsFromText,
  isAdText,
  parseSongDaily,
  matchChartexPosts,
  chartexUserId,
  CHARTEX_PHOTO_MISSING,
  CHARTEX_VIDEO_MISSING,
  parseChartexDate,
  parseChartexProfile,
  tiktokAvatarUrl,
  tiktokIdDate,
} from "@/lib/scraping/chartex-parse";
import { summarizeTikTokProfile } from "@/lib/profile-summary";

// Respuestas de ejemplo de la documentación de Chartex (https://chartex.com/apidocs), recortadas.
const METADATA = {
  data: {
    username: "khaby.lame",
    author_name: "Khabane lame",
    username_total_followers: 162664751,
    following_count: 81,
    video_count: 1352,
    private_account: false,
    bio: "Se vuoi ridere sei nel posto giusto😎",
    username_avatar_url: "https://p16-common-sign.tiktokcdn-eu.com/tos-maliva-avt-0068/abc~tplv-tiktokx-cropcenter:1080:1080.jpeg?x-expires=1795219200",
    median_views: 9650000,
    last_updated_date: "2026-09-30",
  },
};

const video = (id: string, date: string, views: number, extra: Record<string, unknown> = {}) => ({
  rank: 1,
  tiktok_sound_id: "7678009071777139487",
  tiktok_video_id: id,
  tiktok_video_likes: 307600,
  tiktok_video_comments: 7307,
  tiktok_video_saves: 11100,
  tiktok_video_shares: 6721,
  tiktok_video_views: views,
  formatted_create_date: date,
  duration: 31,
  tiktok_name_of_sound: "original sound",
  song_name: "I'll Never Let You Go (feat. 9ver)",
  tiktok_video_description: "They were there yesterday, I promise 🤨 #learnfromkhaby #comedy #Comedy ",
  on_screen_text: null,
  ...extra,
});

const VIDEOS = {
  data: {
    count: 298,
    next: "https://api.chartex.com/external/v1/tiktok/accounts/khaby.lame/video-statistics/?limit=1&page=2",
    previous: null,
    items: [video("7678009073421405471", "25 Aug 2026", 3300000), video("7177832058478234885", "16 Dec 2022", 23192071)],
  },
};

const NOW = new Date("2026-09-01T12:00:00Z");
const link = (id: string, handle = "khaby.lame") => ({ platform: "tiktok" as const, externalId: id, handle, url: `https://www.tiktok.com/@${handle}/video/${id}` });

describe("fechas", () => {
  it("saca la fecha y hora de publicación del id del vídeo", () => {
    expect(tiktokIdDate("7678009073421405471", NOW)?.toISOString()).toBe("2026-08-25T16:36:34.000Z");
    expect(tiktokIdDate("7177832058478234885", NOW)?.toISOString()).toBe("2022-12-16T19:34:18.000Z");
  });
  it("no se inventa una fecha con un id raro o del futuro", () => {
    expect(tiktokIdDate(null)).toBeNull();
    expect(tiktokIdDate("abc")).toBeNull();
    expect(tiktokIdDate("123")).toBeNull();
    expect(tiktokIdDate("7678009073421405471", new Date("2025-01-01T00:00:00Z"))).toBeNull();
  });
  it("entiende formatted_create_date («25 Aug 2026») y fechas ISO", () => {
    expect(parseChartexDate("25 Aug 2026")?.toISOString()).toBe("2026-08-25T00:00:00.000Z");
    expect(parseChartexDate("1 Sept 2026")?.toISOString()).toBe("2026-09-01T00:00:00.000Z");
    expect(parseChartexDate("2026-08-26T08:00:00Z")?.toISOString()).toBe("2026-08-26T08:00:00.000Z");
    expect(parseChartexDate("ayer")).toBeNull();
    expect(parseChartexDate(null)).toBeNull();
  });
  it("ventana de fechas de los enlaces con un día de margen", () => {
    expect(dateWindow([link("7678009073421405471"), link("7177832058478234885")], NOW)).toEqual({ min: "2022-12-15", max: "2026-08-26" });
    expect(dateWindow([{ ...link("1"), externalId: null }], NOW)).toBeNull();
  });
});

describe("isAdText (16/11/2026)", () => {
  it("marca la publicidad por sus hashtags o la etiqueta en el texto", () => {
    expect(isAdText("Nuevo sérum #publi #skincare")).toBe(true);
    expect(isAdText("Con @marca #Ad")).toBe(true);
    expect(isAdText("Colaboración pagada con @marca")).toBe(true);
    expect(isAdText("#adivinanza #baile")).toBe(false);
    expect(isAdText(null)).toBe(false);
  });
  it("marca los hashtags de marca y los códigos de descuento (24/11/2026)", () => {
    expect(isAdText("@BASED #BASEDpartner")).toBe(true);
    expect(isAdText("Nuevas zapas #NikeAmbassador")).toBe(true);
    expect(isAdText("Usa mi código SERGIO10 en la web")).toBe(true);
    expect(isAdText("use code SERGIO for 10% off")).toBe(true);
    expect(isAdText("Código de descuento en la bio")).toBe(true);
    expect(isAdText("#navidad #ciudad #partnerdebaile")).toBe(false);
    expect(isAdText("ig:@sergiiopm21 #publico")).toBe(false);
    expect(isAdText("con el código postal no llega")).toBe(false);
  });
});

describe("hashtagsFromText", () => {
  it("saca los hashtags del texto, en minúsculas y sin repetir", () => {
    expect(hashtagsFromText("Nuevo baile #Canción #fyp #canción y #2026_tour.")).toEqual(["canción", "fyp", "2026_tour"]);
    expect(hashtagsFromText(null)).toEqual([]);
    expect(hashtagsFromText("sin hashtags")).toEqual([]);
  });
});

describe("chartexVideoToPost", () => {
  it("convierte un vídeo de la cuenta en PostStats", () => {
    const p = chartexVideoToPost(VIDEOS.data.items[0], "Khaby.Lame", NOW);
    expect(p).toEqual({
      found: true,
      externalId: "7678009073421405471",
      url: "https://www.tiktok.com/@khaby.lame/video/7678009073421405471",
      handle: "khaby.lame",
      authorId: null,
      views: 3300000,
      likes: 307600,
      comments: 7307,
      shares: 6721,
      publishedAt: new Date("2026-08-25T16:36:34.000Z"),
      caption: "They were there yesterday, I promise 🤨 #learnfromkhaby #comedy #Comedy",
      hashtags: ["learnfromkhaby", "comedy"],
      musicId: "7678009071777139487",
      musicTitle: "original sound",
    });
  });
  it("usa el autor y la URL que da Chartex si vienen (vídeos de un sonido)", () => {
    const p = chartexVideoToPost(video("7177832058478234885", "16 Dec 2022", 5, { username: "Cristineni34", tiktok_video_url: "https://www.tiktok.com/@cristineni34/video/7177832058478234885", tiktok_video_description: undefined, description: "hola #es" }), "otra", NOW);
    expect(p?.handle).toBe("cristineni34");
    expect(p?.url).toBe("https://www.tiktok.com/@cristineni34/video/7177832058478234885");
    expect(p?.hashtags).toEqual(["es"]);
  });
  it("sin contador de views no inventa uno; sin id no es un vídeo", () => {
    expect(chartexVideoToPost(video("7678009073421405471", "25 Aug 2026", 0, { tiktok_video_views: null }), "x", NOW)?.views).toBeNull();
    expect(chartexVideoToPost({ tiktok_video_views: 10 }, "x", NOW)).toBeNull();
  });
});

describe("parseChartexProfile", () => {
  it("da seguidores, bio y los vídeos con views y fecha", () => {
    const p = parseChartexProfile(METADATA, VIDEOS, "khaby.lame", NOW);
    expect(p.followers).toBe(162664751);
    expect(p.bio).toBe("Se vuoi ridere sei nel posto giusto😎");
    expect(p.privateAccount).toBe(false);
    expect(p.videos).toMatchObject([
      { views: 3300000, publishedAt: new Date("2026-08-25T16:36:34.000Z") },
      { views: 23192071, publishedAt: new Date("2022-12-16T19:34:18.000Z") },
    ]);
    expect(p.raw).toHaveLength(2);
    expect(p.avatarUrl).toMatch(/^https:\/\/p16-common-sign\.tiktokcdn-eu\.com\//);
  });
  it("foto de perfil: solo https del CDN de TikTok", () => {
    expect(tiktokAvatarUrl("https://p16-sign-va.tiktokcdn.com/a.jpeg?x=1")).toMatch(/^https:\/\/p16-sign-va\.tiktokcdn\.com\//);
    expect(tiktokAvatarUrl("https://p77.tiktokcdn-us.com/a.jpeg")).not.toBeNull();
    expect(tiktokAvatarUrl("http://p16-sign-va.tiktokcdn.com/a.jpeg")).toBeNull();
    expect(tiktokAvatarUrl("https://tiktokcdn.com.evil.example/a.jpeg")).toBeNull();
    expect(tiktokAvatarUrl("https://169.254.169.254/latest")).toBeNull();
    expect(tiktokAvatarUrl(null)).toBeNull();
    expect(tiktokAvatarUrl("no es una url")).toBeNull();
  });
  it("respuestas vacías o con otra forma no rompen", () => {
    expect(parseChartexProfile(null, {}, "x", NOW)).toEqual({ followers: null, bio: null, avatarUrl: null, userId: null, privateAccount: false, videos: [], raw: [] });
    expect(chartexItems({ data: { items: [null, 3, { tiktok_video_id: "1" }] } })).toEqual([{ tiktok_video_id: "1" }]);
  });
  it("el raw tiene la forma de Apify y sirve para el resumen del perfil del artista", () => {
    const raw = chartexVideoToRaw(VIDEOS.data.items[0], "khaby.lame", NOW);
    expect(raw).toMatchObject({ source: "chartex", id: "7678009073421405471", playCount: 3300000, diggCount: 307600, createTimeISO: "2026-08-25T16:36:34.000Z", videoMeta: { duration: 31 }, hashtags: [{ name: "learnfromkhaby" }, { name: "comedy" }] });
    // Chartex no dice si el sonido es original: no se rellena musicOriginal.
    expect((raw?.musicMeta as Record<string, unknown>).musicOriginal).toBeUndefined();
    const summary = summarizeTikTokProfile(parseChartexProfile(METADATA, VIDEOS, "khaby.lame", NOW).raw, "khaby.lame", NOW);
    expect(summary).not.toBeNull();
  });
});

describe("chartexRefreshFollowers (seguidores en vivo, 17/11/2026)", () => {
  it("lee total_followers del refresco", () => {
    expect(chartexRefreshFollowers({ data: { username: "yvng_luks", refreshed_at: "2026-11-17T20:49:39Z", total_followers: 72083 } })).toBe(72083);
  });
  it("null si TikTok no respondió o no viene el número", () => {
    expect(chartexRefreshFollowers({ status: "error", error: { code: "tiktok_unavailable" } })).toBeNull();
    expect(chartexRefreshFollowers({ data: { total_followers: null } })).toBeNull();
    expect(chartexRefreshFollowers(null)).toBeNull();
  });
});

describe("matchChartexPosts", () => {
  it("empareja por id; un vídeo antiguo que no está es un error pasajero, no «no encontrado» (08/12/2026)", () => {
    const { posts, missingRecent } = matchChartexPosts([link("7678009073421405471"), link("7177832058478234880")], VIDEOS.data.items, "khaby.lame", NOW);
    expect(posts.get(link("7678009073421405471").url)?.views).toBe(3300000);
    expect(posts.get(link("7177832058478234880").url)).toEqual({ found: false, error: CHARTEX_VIDEO_MISSING });
    expect(missingRecent).toBe(false);
  });
  it("una publicación de fotos que Chartex no devuelve es siempre un error puntual, nunca «no encontrada» (A1)", () => {
    const photo = { ...link("7177832058478234880"), url: "https://www.tiktok.com/@khaby.lame/photo/7177832058478234880", kind: "photo" as const };
    const { posts } = matchChartexPosts([photo], VIDEOS.data.items, "khaby.lame", NOW);
    expect(posts.get(photo.url)).toEqual({ found: false, error: CHARTEX_PHOTO_MISSING });
  });
  it("id del autor (N1/A7): de los campos habituales, solo si es un número", () => {
    expect(chartexUserId({ tiktok_user_id: "6812345678901234567" })).toBe("6812345678901234567");
    expect(chartexUserId({ user_id: 6812345678 })).toBe("6812345678");
    expect(chartexUserId({ user_id: "MS4wLjABAAAA" })).toBeNull();
    expect(chartexUserId(null)).toBeNull();
  });
  it("un vídeo recién publicado que Chartex aún no tiene es un error puntual (se reintenta, no quita pagos)", () => {
    const recent = new Date("2026-08-26T10:00:00Z");
    const { posts, missingRecent } = matchChartexPosts([link("7678009073421405472")], [], "khaby.lame", recent);
    expect(posts.get(link("7678009073421405472").url)?.found).toBe(false);
    expect(posts.get(link("7678009073421405472").url)?.error).toContain("Chartex");
    expect(missingRecent).toBe(true);
  });
});

describe("fetchTikTokPosts (llamadas a Chartex)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
  });
  const load = async () => {
    vi.doMock("server-only", () => ({}));
    vi.stubEnv("CHARTEX_APP_ID", "app-id-de-prueba");
    vi.stubEnv("CHARTEX_APP_TOKEN", "token-de-prueba");
    return import("@/lib/scraping/chartex");
  };
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  it("manda las cabeceras de Chartex y pide los vídeos de la cuenta en la ventana de fechas", async () => {
    const fetchMock = vi.fn(async () => reply(200, VIDEOS));
    vi.stubGlobal("fetch", fetchMock);
    const { fetchTikTokPosts } = await load();
    const r = await fetchTikTokPosts([link("7678009073421405471")]);
    expect(r.get(link("7678009073421405471").url)?.views).toBe(3300000);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toContain("/external/v1/tiktok/accounts/khaby.lame/video-statistics/");
    expect(url.searchParams.get("min_create_date")).toBe("2026-08-24");
    expect(url.searchParams.get("max_create_date")).toBe("2026-08-26");
    expect(init.headers).toMatchObject({ "X-APP-ID": "app-id-de-prueba", "X-APP-TOKEN": "token-de-prueba" });
    // La clave nunca va en la URL.
    expect(String(url)).not.toContain("token-de-prueba");
  });

  it("una cuenta que Chartex no tiene se da de alta y sus enlaces quedan como error (no «no encontrado»)", async () => {
    const fetchMock = vi.fn(async (u: URL | string) => (String(u).endsWith("/tiktok/accounts/add/") ? reply(201, { data: { status: "added" } }) : reply(404, { detail: "Not found" })));
    vi.stubGlobal("fetch", fetchMock);
    const { fetchTikTokPosts } = await load();
    const r = await fetchTikTokPosts([link("7177832058478234885", "nueva")]);
    expect(r.get(link("7177832058478234885", "nueva").url)?.error).toContain("dado de alta");
    const add = fetchMock.mock.calls.find((c) => String(c[0]).endsWith("/tiktok/accounts/add/")) as unknown as [URL, RequestInit];
    expect(JSON.parse(String(add[1].body))).toEqual({ identifier: "nueva" });
  });

  it("credenciales que no valen lanzan (como un fallo de Apify), sin la clave en el mensaje", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply(401, { detail: "Invalid credentials" })));
    const { fetchTikTokPosts } = await load();
    const err = await fetchTikTokPosts([link("7678009073421405471")]).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain("401");
    expect((err as Error).message).not.toContain("token-de-prueba");
  });

  it("un fallo puntual de TikTok (424) deja el enlace como error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply(424, { detail: "Platform did not return data" })));
    const { fetchTikTokPosts } = await load();
    const r = await fetchTikTokPosts([link("7678009073421405471")]);
    expect(r.get(link("7678009073421405471").url)?.error).toContain("424");
  });

  // Auditoría 01/12/2026: con la paginación sin agotar no se puede decir que un vídeo no está.
  const OLD = "7177832058478234880";
  const page = (n: number, next: boolean) => ({ data: { items: [{ tiktok_video_id: `71778320584782349${String(n).padStart(2, "0")}`, tiktok_video_views: 10 }], next: next ? `https://api.chartex.com/x?page=${n + 1}` : null } });
  const pageOf = (u: URL | string) => Number(new URL(String(u)).searchParams.get("page"));

  it("si el vídeo está en la página 4 (más allá de MAX_PAGES) queda inconcluso, no «no encontrado»", async () => {
    const fetchMock = vi.fn(async (u: URL | string) => (String(u).includes("/video-statistics/") ? reply(200, page(pageOf(u), true)) : reply(200, {})));
    vi.stubGlobal("fetch", fetchMock);
    const { fetchTikTokPosts } = await load();
    const r = await fetchTikTokPosts([link(OLD)]);
    const p = r.get(link(OLD).url);
    expect(p?.found).toBe(false);
    expect(p?.error).toContain("no se han leído todos");
    expect(fetchMock.mock.calls.filter((c) => String(c[0]).includes("/video-statistics/"))).toHaveLength(3);
  });

  it("con la lista leída entera, un vídeo antiguo que no está tampoco es «no encontrado»: se comprueba por la URL (08/12/2026)", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: URL | string) => (String(u).includes("/video-statistics/") ? reply(200, page(pageOf(u), pageOf(u) < 2)) : reply(200, {}))));
    const { fetchTikTokPosts } = await load();
    const r = await fetchTikTokPosts([link(OLD)]);
    expect(r.get(link(OLD).url)).toEqual({ found: false, error: CHARTEX_VIDEO_MISSING });
  });

  it("sin tiempo (maxSecs) no se llama a Chartex y los enlaces vuelven como «aplazado»", async () => {
    const fetchMock = vi.fn(async () => reply(200, VIDEOS));
    vi.stubGlobal("fetch", fetchMock);
    const { fetchTikTokPosts } = await load();
    const r = await fetchTikTokPosts([link(OLD)], { maxSecs: 0 });
    expect(r.get(link(OLD).url)?.error).toContain("aplazada");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("si el tiempo se acaba entre páginas, lo que falta vuelve como «aplazado»", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const fetchMock = vi.fn(async (u: URL | string) => {
        vi.setSystemTime(Date.now() + 60_000);
        return reply(200, page(pageOf(u), true));
      });
      vi.stubGlobal("fetch", fetchMock);
      const { fetchTikTokPosts } = await load();
      const r = await fetchTikTokPosts([link(OLD)], { maxSecs: 30 });
      expect(r.get(link(OLD).url)?.error).toContain("aplazada");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("parseSongDaily (informe de campaña, 16/11/2026)", () => {
  it("días ordenados con creaciones, views y streams; las creaciones negativas cuentan como 0", () => {
    const json = { data: { song_name: "SECRETNOVIO", statistics: [
      { date: "2026-11-11", "tiktok-creates": 121, "tiktok-video-views": 283779, "spotify-streams": 37100, "spotify-popularity": 55 },
      { date: "2026-11-10", "tiktok-creates": -3, "tiktok-video-views": 303443, "spotify-streams": null },
      { date: "mal", "tiktok-creates": 1 },
    ] } };
    expect(parseSongDaily(json)).toEqual({ songName: "SECRETNOVIO", days: [
      { date: "2026-11-10", creates: 0, views: 303443, streams: null },
      { date: "2026-11-11", creates: 121, views: 283779, streams: 37100 },
    ] });
    expect(parseSongDaily(null)).toEqual({ songName: null, days: [] });
  });
});
