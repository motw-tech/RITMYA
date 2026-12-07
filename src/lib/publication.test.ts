import { describe, expect, it } from "vitest";
import { authorMismatch, campaignAuthorIds, checkPublication, measureOutcome, payoutHeldText, type PublicationContext } from "@/lib/publication";
import { expectedPostKind, hashtagsIn, instagramAudioId, parseVideoLink, postKindMismatch, tiktokMusicId, withAccountHandle } from "@/lib/video-links";

describe("enlaces de vídeos publicados", () => {
  it("TikTok", () => {
    expect(parseVideoLink("https://www.tiktok.com/@Lucia.baila/video/7234567890123456789?is_from_webapp=1&sender_device=pc")).toEqual({
      platform: "tiktok",
      externalId: "7234567890123456789",
      handle: "lucia.baila",
      url: "https://www.tiktok.com/@Lucia.baila/video/7234567890123456789",
      kind: "video",
    });
    expect(parseVideoLink("https://vm.tiktok.com/ZMabc123/")).toMatchObject({ platform: "tiktok", externalId: null });
    expect(parseVideoLink("https://www.tiktok.com/@lucia")).toBeNull();
  });
  it("TikTok: carruseles de fotos (…/photo/…, A1 06/12/2026) se leen por el id de la publicación", () => {
    expect(parseVideoLink("https://www.tiktok.com/@lucia.baila/photo/7234567890123456789?is_from_webapp=1")).toEqual({
      platform: "tiktok",
      externalId: "7234567890123456789",
      handle: "lucia.baila",
      url: "https://www.tiktok.com/@lucia.baila/photo/7234567890123456789",
      kind: "photo",
    });
  });
  it("TikTok: otras formas del mismo vídeo (M6), mayúsculas y el @ vacío (L-V4)", () => {
    const id = "7300000000000000001";
    for (const u of [`https://m.tiktok.com/v/${id}.html`, `https://www.tiktok.com/embed/v2/${id}`, `https://www.tiktok.com/embed/${id}`, `https://www.tiktok.com/@/video/${id}`]) {
      expect(parseVideoLink(u)).toMatchObject({ platform: "tiktok", externalId: id, handle: null, url: `https://www.tiktok.com/embed/v2/${id}` });
    }
    expect(parseVideoLink(`https://www.tiktok.com/@Ana/VIDEO/${id}`)).toMatchObject({ externalId: id, handle: "ana", kind: "video" });
    expect(parseVideoLink(`https://www.tiktok.com/embed/v2/abc`)).toBeNull();
  });
  it("TikTok: se lee con la cuenta vinculada de ahora (L-V1)", () => {
    const id = "7300000000000000001";
    const old = parseVideoLink(`https://www.tiktok.com/@ana/photo/${id}`)!;
    expect(withAccountHandle(old, "@Ana.Music")).toEqual({ ...old, handle: "ana.music", url: `https://www.tiktok.com/@ana.music/photo/${id}` });
    expect(withAccountHandle(old, "ana")).toBe(old);
    expect(withAccountHandle(old, null)).toBe(old);
    const embed = parseVideoLink(`https://www.tiktok.com/embed/v2/${id}`)!;
    expect(withAccountHandle(embed, "ana")).toMatchObject({ handle: "ana", url: `https://www.tiktok.com/@ana/video/${id}` });
    const ig = parseVideoLink("https://www.instagram.com/reel/C1a2B3c4D5e/")!;
    expect(withAccountHandle(ig, "ana")).toBe(ig);
  });
  it("Instagram: /share/ es un token, no el shortcode (M5)", () => {
    expect(parseVideoLink("https://www.instagram.com/share/reel/BAabc123xyz/")).toBeNull();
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
    expect(r.checks).toEqual({ found: "ok", owner: "ok", sound: "n/a", hashtags: "ok", window: "ok", format: "n/a" });
    expect(r.internal).toEqual([]);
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
    expect(r.internal).toEqual([]);
  });
  it("aprobado por el artista: lo que no cuadra no lo deshace, queda como nota interna para Ritmya (AD4, 06/12/2026)", () => {
    const reviewed = { ...ctx, reviewedByArtist: true };
    const gone = checkPublication({ found: false }, reviewed);
    expect(gone.verdict).toBe("verified");
    expect(gone.fix).toEqual([]);
    expect(gone.internal.join(" ")).toContain("No encontramos la publicación");
    const other = checkPublication({ ...post, handle: "otra" }, reviewed);
    expect(other.verdict).toBe("verified");
    expect(other.checks.owner).toBe("fail");
    expect(other.internal.join(" ")).toContain("@otra");
    const photo = checkPublication(post, { ...reviewed, expectedKind: "photo", postKind: "video" });
    expect(photo.verdict).toBe("verified");
    expect(photo.internal.join(" ")).toContain("fotos");
  });
  it("cuenta por el id del autor cuando lo hay (N1/A7): el @ no basta", () => {
    const withIds = { ...ctx, linkedAuthorIds: ["6600000000000000001"] };
    // Mismo @ pero otro id (un @ que se ha cambiado y ahora usa otra cuenta): no es su cuenta.
    const r = checkPublication({ ...post, authorId: "6600000000000000999" }, withIds);
    expect(r.verdict).toBe("failed");
    expect(r.checks.owner).toBe("fail");
    // Otro @ con su id (ha cambiado su usuario después de vincular): sí es su cuenta.
    expect(checkPublication({ ...post, handle: "lucia.nueva", authorId: "6600000000000000001" }, withIds).checks.owner).toBe("ok");
    // Sin id en la lectura o sin id guardado: por el @, como antes.
    expect(checkPublication(post, withIds).checks.owner).toBe("ok");
    expect(checkPublication({ ...post, authorId: "6600000000000000999" }, ctx).checks.owner).toBe("ok");
  });
  it("formato de la propuesta (A7): fotos o vídeo, solo cuando se sabe", () => {
    expect(checkPublication(post, { ...ctx, expectedKind: "photo", postKind: "photo" }).checks.format).toBe("ok");
    const wrong = checkPublication(post, { ...ctx, expectedKind: "video", postKind: "photo" });
    expect(wrong.verdict).toBe("failed");
    expect(wrong.fix.join(" ")).toContain("Tu propuesta es de vídeo");
    expect(checkPublication(post, { ...ctx, expectedKind: "photo", postKind: null }).checks.format).toBe("n/a");
  });
});

describe("formato de la publicación (A7) y cobros (AD3)", () => {
  it("expectedPostKind y postKindMismatch", () => {
    expect(expectedPostKind("photo_trend")).toBe("photo");
    expect(expectedPostKind("dance_trend")).toBe("video");
    expect(expectedPostKind("lipsync")).toBe("video");
    expect(expectedPostKind(null)).toBeNull();
    expect(postKindMismatch("video", "photo_trend")).toContain("participas con fotos");
    expect(postKindMismatch("photo", "lipsync")).toContain("participas con un vídeo");
    expect(postKindMismatch("photo", "photo_trend")).toBeNull();
    expect(postKindMismatch(null, "photo_trend")).toBeNull();
    expect(postKindMismatch("video", null)).toBeNull();
  });
  it("campaignAuthorIds: solo de la cuenta de la propuesta y vinculada", () => {
    const accounts = [
      { handle: "lucia", link_status: "linked", external_user_id: "1" },
      { handle: "otra", link_status: "linked", external_user_id: "2" },
      { handle: "vieja", link_status: "unlinked", external_user_id: "3" },
      { handle: "sinid", link_status: "linked", external_user_id: null },
    ];
    expect(campaignAuthorIds(accounts, "lucia")).toEqual(["1"]);
    expect(campaignAuthorIds(accounts, null)).toEqual(["1", "2"]);
  });
  it("payoutHeldText: el texto de Joan", () => {
    const joan = "Esta campaña no la puedes cobrar porque has borrado o archivado el vídeo. Desarchívalo o vuelve a publicarlo.";
    expect(payoutHeldText(["Verano"])).toBe(`${joan}\nCampaña: «Verano»`);
    expect(payoutHeldText(["A", "B", "A"])).toBe(`${joan}\nCampañas: «A», «B»`);
    expect(payoutHeldText([])).toBe(joan);
  });
  it("authorMismatch: por id si lo hay; si no, por el usuario que da la red (A7)", () => {
    expect(authorMismatch({ found: true, authorId: "1", handle: "otro" }, ["lucia"], ["1"])).toBeNull();
    expect(authorMismatch({ found: true, authorId: "2", handle: "lucia" }, ["lucia"], ["1"])).toMatch(/otra cuenta \(@lucia\)/);
    expect(authorMismatch({ found: true, authorId: "2", handle: "Otro" }, ["lucia"], [])).toMatch(/otra cuenta \(@otro\), no de tu cuenta vinculada \(@lucia\)/);
    expect(authorMismatch({ found: true, handle: "lucia" }, ["lucia"], [])).toBeNull();
    expect(authorMismatch({ found: true }, ["lucia"], ["1"])).toBeNull();
    expect(authorMismatch({ found: false, authorId: "2" }, ["lucia"], ["1"])).toBeNull();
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
