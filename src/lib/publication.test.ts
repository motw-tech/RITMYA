import { describe, expect, it } from "vitest";
import { checkPublication, measureOutcome, type PublicationContext } from "@/lib/publication";
import { hashtagsIn, instagramAudioId, parseVideoLink, tiktokMusicId } from "@/lib/video-links";

describe("enlaces de vídeos publicados", () => {
  it("TikTok", () => {
    expect(parseVideoLink("https://www.tiktok.com/@Lucia.baila/video/7234567890123456789?is_from_webapp=1&sender_device=pc")).toEqual({
      platform: "tiktok",
      externalId: "7234567890123456789",
      handle: "lucia.baila",
      url: "https://www.tiktok.com/@Lucia.baila/video/7234567890123456789",
    });
    expect(parseVideoLink("https://vm.tiktok.com/ZMabc123/")).toMatchObject({ platform: "tiktok", externalId: null });
    expect(parseVideoLink("https://www.tiktok.com/@lucia")).toBeNull();
  });
  it("Instagram", () => {
    expect(parseVideoLink("https://www.instagram.com/reel/C1a2B3c4D5e/?igsh=xyz")).toMatchObject({ platform: "instagram", externalId: "C1a2B3c4D5e", url: "https://www.instagram.com/reel/C1a2B3c4D5e/" });
    expect(parseVideoLink("https://instagram.com/p/C1a2B3c4D5e/")).toMatchObject({ platform: "instagram", externalId: "C1a2B3c4D5e" });
    expect(parseVideoLink("https://www.instagram.com/lucia/")).toBeNull();
  });
  it("YouTube", () => {
    expect(parseVideoLink("https://youtube.com/shorts/dQw4w9WgXcQ?si=1")).toMatchObject({ platform: "youtube", externalId: "dQw4w9WgXcQ", url: "https://www.youtube.com/shorts/dQw4w9WgXcQ" });
    expect(parseVideoLink("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3")).toMatchObject({ externalId: "dQw4w9WgXcQ" });
    expect(parseVideoLink("https://youtu.be/dQw4w9WgXcQ")).toMatchObject({ externalId: "dQw4w9WgXcQ" });
    expect(parseVideoLink("https://www.facebook.com/watch?v=1")).toBeNull();
    expect(parseVideoLink("no es un enlace")).toBeNull();
  });
  it("sounds y hashtags", () => {
    expect(tiktokMusicId("https://www.tiktok.com/music/Mi-cancion-7301234567890123456?lang=es")).toBe("7301234567890123456");
    expect(instagramAudioId("https://www.instagram.com/reels/audio/123456789012345/")).toBe("123456789012345");
    expect(hashtagsIn("¡Nuevo! #Viralizamos #CanciónDelVerano y más")).toEqual(["viralizamos", "canciondelverano"]);
  });
});

describe("verificación de la publicación", () => {
  const ctx: PublicationContext = {
    platform: "tiktok",
    linkedHandles: ["lucia.baila"],
    requiredHashtags: ["viralizamos"],
    approvedAt: new Date("2026-11-01T10:00:00Z"),
    deadline: new Date("2026-11-04T10:00:00Z"),
    graceHours: 24,
  };
  const post = { found: true, handle: "lucia.baila", caption: "Bailando #Viralizamos", hashtags: ["viralizamos"], musicId: "7301234567890123456", musicTitle: "Mi canción", publishedAt: new Date("2026-11-02T18:00:00Z"), views: 1200 };

  it("todo correcto → verificado", () => {
    const r = checkPublication(post, ctx);
    expect(r.verdict).toBe("verified");
    expect(r.checks).toEqual({ found: "ok", owner: "ok", sound: "n/a", hashtags: "ok", window: "ok" });
  });
  it("no encontrado → no válido", () => {
    expect(checkPublication({ found: false }, ctx).verdict).toBe("failed");
  });
  it("desde otra cuenta o sin el hashtag → no válido (el creador lo corrige)", () => {
    expect(checkPublication({ ...post, handle: "otra" }, ctx).verdict).toBe("failed");
    const r = checkPublication({ ...post, caption: "Bailando", hashtags: [] }, ctx);
    expect(r.verdict).toBe("failed");
    expect(r.notes.join(" ")).toContain("#viralizamos");
  });
  it("menciones obligatorias (16/11/2026): se buscan en el texto, sin distinguir mayúsculas", () => {
    const withMention = { ...ctx, requiredHashtags: ["viralizamos", "@anmi.music"] };
    expect(checkPublication({ ...post, caption: "Bailando #Viralizamos con @ANMI.music." }, withMention).verdict).toBe("verified");
    const r = checkPublication(post, withMention);
    expect(r.verdict).toBe("failed");
    expect(r.fix.join(" ")).toContain("Falta la mención: @anmi.music");
    expect(checkPublication({ ...post, caption: null }, withMention).checks.hashtags).toBe("unknown");
  });
  it("sin cuenta vinculada en esa red → no válido", () => {
    expect(checkPublication(post, { ...ctx, linkedHandles: [] }).verdict).toBe("failed");
  });
  it("el sound ya no se comprueba (23/11/2026): otro sonido no manda el vídeo a revisión", () => {
    const r = checkPublication({ ...post, musicId: "1", musicTitle: "Otra" }, ctx);
    expect(r.verdict).toBe("verified");
    expect(r.notes.join(" ")).not.toMatch(/sonido/i);
  });
  it("tarde o antes de aprobar → revisión manual", () => {
    expect(checkPublication({ ...post, publishedAt: new Date("2026-11-06T12:00:00Z") }, ctx).verdict).toBe("review");
    expect(checkPublication({ ...post, publishedAt: new Date("2026-10-30T12:00:00Z") }, ctx).verdict).toBe("review");
    // Dentro del margen de 24 h tras el plazo: correcto.
    expect(checkPublication({ ...post, publishedAt: new Date("2026-11-05T09:00:00Z") }, ctx).verdict).toBe("verified");
  });
  it("datos que la red no da → revisión manual", () => {
    expect(checkPublication({ ...post, handle: null }, ctx).verdict).toBe("review");
    expect(checkPublication({ ...post, musicId: null, musicTitle: null }, { ...ctx, platform: "youtube" }).verdict).toBe("verified");
  });
  it("aprobado por el artista con el enlace ya publicado → aprobado está (23/11/2026)", () => {
    const reviewed = { ...ctx, reviewedByArtist: true };
    // Publicado antes de su aprobación, sin el hashtag y sin poder leer la cuenta: verificado.
    const r = checkPublication({ ...post, handle: null, caption: "Bailando", hashtags: [], publishedAt: new Date("2026-10-30T12:00:00Z") }, reviewed);
    expect(r.verdict).toBe("verified");
    expect(r.notes).toEqual([]);
    // Lo único que sigue contando: que el vídeo exista y que sea de su cuenta.
    expect(checkPublication({ found: false }, reviewed).verdict).toBe("failed");
    expect(checkPublication({ ...post, handle: "otra" }, reviewed).verdict).toBe("failed");
  });
});

describe("medición diaria de views (#307)", () => {
  it("encontrado con views → medido", () => {
    expect(measureOutcome({ found: true, views: 1200 })).toBe("measured");
    expect(measureOutcome({ found: true, views: 0 })).toBe("measured");
  });
  it("encontrado sin contador → sin views (no cuenta como retirado)", () => {
    expect(measureOutcome({ found: true, views: null })).toBe("no_views");
    expect(measureOutcome({ found: true })).toBe("no_views");
  });
  it("no encontrado → no encontrado", () => {
    expect(measureOutcome({ found: false })).toBe("not_found");
    // Error puntual de la red (B4): ni medición ni «no encontrado».
    expect(measureOutcome({ found: false, error: "Timeout" })).toBe("error");
  });
});

describe("repaso del frente G", () => {
  it("lotes de Apify en orden de prioridad: cada lote va en el puesto de su primer enlace", async () => {
    const { priorityBatches } = await import("@/lib/publication");
    const item = (id: string, platform: string, externalId: string | null) => ({ id, link: { platform, externalId } });
    const out = priorityBatches([item("a", "tiktok", "1"), item("b", "instagram", "2"), item("c", "tiktok", "3"), item("d", "tiktok", null), item("e", "tiktok", "5"), item("f", "instagram", "6")], 2);
    expect(out.map((c) => c.items.map((x) => x.id))).toEqual([["a", "c"], ["b", "f"], ["d"], ["e"]]);
  });
  it("decisión vieja: enlace o estado cambiados", async () => {
    const { staleDecision } = await import("@/lib/publication");
    expect(staleDecision({ hint: "link_changed" })).toBe(true);
    expect(staleDecision({ hint: "status_changed" })).toBe(true);
    expect(staleDecision({ hint: "removed" })).toBe(false);
    expect(staleDecision(null)).toBe(false);
  });
  it("aviso de vídeo retirado", async () => {
    const { removedNoticeText } = await import("@/lib/publication");
    const t = removedNoticeText({ campaign: "Verano", paymentDropped: "100 €", bonusInPlay: true });
    expect(t).toContain("«Verano»");
    expect(t).toContain("El pago de 100 € que esperaba saldo de la organización ya no se hará.");
    expect(t).toContain("El bonus que tenía en juego se pierde.");
    expect(removedNoticeText({ campaign: "Verano" })).not.toContain("pago");
  });
});
