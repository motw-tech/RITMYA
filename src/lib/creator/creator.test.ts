import { describe, expect, it } from "vitest";
import { HandleError, normalizeHandle, parseAnyVideoUrl, parseVideoUrl, profileUrl } from "@/lib/scraping/urls";
import { cleanIban, cleanRevolutTag, ibanError, ibanFixable, isRevolutIban, isSepaIban, maskIban, spanishTaxIdError } from "@/lib/creator/fiscal";
import { favoriteArtistsSchema, fiscalSchema, invoiceFree, nichesSchema } from "@/lib/creator/validation";
import { artistLabel, artistSuggestions, knownArtists } from "@/lib/niches";
import { campaignAvailability } from "@/lib/creator/rules";
import { DEFAULT_PRICING, creatorPricing, pickPrimaryAccount, priceBoundsEur, proposalRangeFor, summarizeVideos } from "@/lib/pricing";
import { POINTS, scoreRow } from "@/lib/ranking-rules";

describe("usuarios de redes (#113, #33)", () => {
  it("TikTok: @, enlace y minúsculas", () => {
    expect(normalizeHandle("tiktok", "@Pepe.Baila")).toBe("pepe.baila");
    expect(normalizeHandle("tiktok", "https://www.tiktok.com/@Pepe/video/7234567890123456789")).toBe("pepe");
    expect(normalizeHandle("tiktok", "tiktok.com/@pepe")).toBe("pepe");
  });
  it("TikTok: los enlaces cortos se rechazan con un mensaje claro", () => {
    expect(() => normalizeHandle("tiktok", "https://vm.tiktok.com/ZMabc123/")).toThrow(HandleError);
  });
  it("Instagram: perfil sí, publicación no", () => {
    expect(normalizeHandle("instagram", "https://www.instagram.com/Laura_Canta/")).toBe("laura_canta");
    expect(() => normalizeHandle("instagram", "https://www.instagram.com/reel/Cx12345/")).toThrow(HandleError);
  });
  it("YouTube: @handle y /channel/ID (que distingue mayúsculas); /user y /c se rechazan", () => {
    expect(normalizeHandle("youtube", "https://www.youtube.com/@MiCanal")).toBe("micanal");
    expect(normalizeHandle("youtube", "https://www.youtube.com/channel/UCabcdefghijklmnopqrstuV")).toBe("UCabcdefghijklmnopqrstuV");
    expect(profileUrl("youtube", "UCabcdefghijklmnopqrstuV")).toBe("https://www.youtube.com/channel/UCabcdefghijklmnopqrstuV");
    expect(() => normalizeHandle("youtube", "https://www.youtube.com/user/viejo")).toThrow(HandleError);
    expect(() => normalizeHandle("youtube", "https://www.youtube.com/c/viejo")).toThrow(HandleError);
  });
  it("Facebook no es una red del producto", () => {
    expect(() => normalizeHandle("facebook", "pagina")).toThrow(HandleError);
  });
});

describe("enlaces de vídeo (#37, #290)", () => {
  it("TikTok con usuario e id; clave única", () => {
    const v = parseVideoUrl("https://www.tiktok.com/@Pepe/video/7234567890123456789?is_from_webapp=1");
    expect(v).toMatchObject({ ok: true, platform: "tiktok", key: "tiktok:7234567890123456789", handle: "pepe", url: "https://www.tiktok.com/@pepe/video/7234567890123456789", kind: "video" });
    // Fotos y vídeo comparten la clave: la misma publicación no vale dos veces aunque se pegue con la otra forma (N2).
    expect(parseVideoUrl("https://www.tiktok.com/@Pepe/photo/7234567890123456789")).toMatchObject({ ok: true, key: "tiktok:7234567890123456789", kind: "photo" });
  });
  it("Instagram reel y YouTube shorts / watch / youtu.be", () => {
    expect(parseVideoUrl("https://www.instagram.com/reel/Cx_123-ab/")).toMatchObject({ ok: true, platform: "instagram", key: "instagram:Cx_123-ab", handle: null });
    expect(parseVideoUrl("https://www.instagram.com/laura/reel/Cx_123-ab/")).toMatchObject({ ok: true, handle: "laura" });
    expect(parseVideoUrl("https://youtube.com/shorts/dQw4w9WgXcQ")).toMatchObject({ ok: true, key: "youtube:dQw4w9WgXcQ" });
    expect(parseVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3")).toMatchObject({ ok: true, key: "youtube:dQw4w9WgXcQ" });
    expect(parseVideoUrl("https://youtu.be/dQw4w9WgXcQ")).toMatchObject({ ok: true, key: "youtube:dQw4w9WgXcQ" });
  });
  it("rechaza otros dominios, esquemas peligrosos, perfiles y enlaces cortos", () => {
    for (const bad of ["javascript:alert(1)", "data:text/html,hola", "http://evil.example/x", "https://www.tiktok.com/@pepe", "https://vm.tiktok.com/ZMabc/", "https://www.youtube.com/@canal", "https://www.instagram.com/laura/"]) {
      expect(parseVideoUrl(bad).ok).toBe(false);
    }
  });
});

describe("datos fiscales (#233)", () => {
  it("IBAN con dígitos de control", () => {
    expect(ibanError("ES91 2100 0418 4502 0005 1332")).toBeNull();
    expect(ibanError("ES92 2100 0418 4502 0005 1332")).toMatch(/control/);
    expect(ibanError("ES91 2100 0418 4502 0005 133")).toMatch(/24 caracteres/);
    expect(ibanError("ES12 3456")).toBe("Un IBAN de ES tiene 24 caracteres y este tiene 8.");
    expect(ibanError("1234 5678")).toMatch(/dos letras del país/);
    expect(ibanError("ES91 2100 0418 4502 0005 13.2")).toMatch(/letras y números/);
    expect(cleanIban("es91 2100-0418")).toBe("ES9121000418");
    expect(maskIban("ES9121000418450200051332")).toBe("ES91 ···· 1332");
  });
  it("solo IBAN de la zona SEPA", () => {
    expect(ibanError("DE89 3704 0044 0532 0130 00")).toBeNull();
    expect(ibanError("BR18 0036 0305 0000 1000 9795 493C 1")).toMatch(/zona SEPA/);
    expect(isSepaIban("GB82WEST12345698765432")).toBe(true);
  });
  it("IBAN corregible con el cobro abierto solo tras una devolución sin remesa ni Adyen", () => {
    const base = { returned_at: "2026-11-01T10:00:00Z", batch_id: null, transfer_provider_ref: null, transfer_claimed_at: null };
    expect(ibanFixable(base)).toBe(true);
    expect(ibanFixable({ ...base, returned_at: null })).toBe(false);
    expect(ibanFixable({ ...base, batch_id: "b" })).toBe(false);
    expect(ibanFixable({ ...base, transfer_claimed_at: "2026-11-02T10:00:00Z" })).toBe(false);
  });
  it("NIF, NIE y CIF españoles", () => {
    expect(spanishTaxIdError("12345678Z")).toBeNull();
    expect(spanishTaxIdError("12345678A")).toMatch(/letra/);
    expect(spanishTaxIdError("X1234567L")).toBeNull();
    expect(spanishTaxIdError("B12345674")).toBeNull();
  });
  it("el esquema no admite «OT» como país fiscal ni un NIF español erróneo", () => {
    const base = { fiscal_name: "Laura Pérez", tax_id: "12345678Z", address: "Calle Mayor 1", city: "Madrid", postal_code: "28001", country: "ES", iban: "ES9121000418450200051332", kind: "autonomo" as const };
    expect(fiscalSchema.safeParse(base).success).toBe(true);
    expect(fiscalSchema.safeParse({ ...base, country: "OT" }).success).toBe(false);
    expect(fiscalSchema.safeParse({ ...base, tax_id: "12345678A" }).success).toBe(false);
  });
  it("usuario de Revolut: sin @, en minúsculas y solo con IBAN de Revolut (24/11/2026)", () => {
    const base = { fiscal_name: "Laura Pérez", tax_id: "12345678Z", address: "Calle Mayor 1", city: "Madrid", postal_code: "28001", country: "ES", kind: "particular" as const };
    const rev = fiscalSchema.safeParse({ ...base, iban: "LT353250012345678901", revolut_tag: " @Laura.Perez " });
    expect(rev.success && rev.data.revolut_tag).toBe("laura.perez");
    // Las «s» se conservan; solo se quitan los espacios (auditoría 25/11/2026: /s+/ borraba todas las «s»).
    const s = fiscalSchema.safeParse({ ...base, iban: "LT353250012345678901", revolut_tag: "@sergiopm" });
    expect(s.success && s.data.revolut_tag).toBe("sergiopm");
    expect(cleanRevolutTag(" @Jesus Sanz ")).toBe("jesussanz");
    expect(cleanRevolutTag("@sss")).toBe("sss");
    // Con un IBAN de otro banco no se guarda.
    const bank = fiscalSchema.safeParse({ ...base, iban: "ES9121000418450200051332", revolut_tag: "laura" });
    expect(bank.success && bank.data.revolut_tag).toBeUndefined();
    expect(fiscalSchema.safeParse({ ...base, iban: "LT353250012345678901", revolut_tag: "la ura!" }).success).toBe(false);
    expect(fiscalSchema.safeParse({ ...base, iban: "LT353250012345678901", revolut_tag: "" }).success).toBe(true);
  });
  it("sonidos solo de la lista y como mucho 2; artistas de 1 a 4", () => {
    // Tipo de sonidos (16/11/2026): de la lista y como mucho 2; los tipos de vídeo de antes ya no valen.
    expect(nichesSchema.safeParse(["maleanteo", "pop"]).success).toBe(true);
    expect(nichesSchema.safeParse(["humor"]).success).toBe(false);
    expect(nichesSchema.safeParse(["maleanteo", "pop", "rap"]).success).toBe(false);
    expect(favoriteArtistsSchema.safeParse(["jc", "rosalia", "omar_montes", "judeline"]).success).toBe(true);
    expect(favoriteArtistsSchema.safeParse(["jc", "rosalia", "omar_montes", "judeline", "cyril"]).success).toBe(false);
    expect(favoriteArtistsSchema.safeParse([]).success).toBe(false);
  });
  it("artistas escritos a mano (C15): la lista por su clave, los demás por su nombre", () => {
    expect(favoriteArtistsSchema.parse(["Rosalía", "  Bad   Bunny ", "omar montes"])).toEqual(["rosalia", "Bad Bunny", "omar_montes"]);
    expect(favoriteArtistsSchema.parse(["bad bunny", "Bad Bunny", "jc"])).toEqual(["bad bunny", "jc"]);
    expect(favoriteArtistsSchema.safeParse(["x"]).success).toBe(false);
    expect(favoriteArtistsSchema.safeParse(["a".repeat(41)]).success).toBe(false);
    expect(favoriteArtistsSchema.safeParse(["Quevedo", "Saiko", "Myke Towers", "Feid", "Eladio"]).error?.issues[0]?.message).toMatch(/Como máximo 4/);
  });
  it("knownArtists conserva los escritos a mano y artistSuggestions busca sin tildes", () => {
    expect(knownArtists(["jc", "Quevedo", "", "quevedo"])).toEqual(["jc", "Quevedo"]);
    expect(artistSuggestions("rosa", []).map(([k]) => k)).toEqual(["rosalia"]);
    expect(artistSuggestions("", ["jc"]).some(([k]) => k === "jc")).toBe(false);
    expect(artistLabel("rosalia")).toBe("Rosalía");
    expect(artistLabel("Quevedo")).toBe("Quevedo");
  });
});

describe("disponibilidad de una campaña (#120)", () => {
  const c = { status: "active", end_date: "2026-12-31", budget_cents: 100000, max_creators: 3 };
  it("abierta, llena, sin bolsa, terminada y cerrada", () => {
    expect(campaignAvailability(c, 1, 100000, "2026-11-04")).toBe("abierta");
    expect(campaignAvailability(c, 3, 100000, "2026-11-04")).toBe("llena");
    expect(campaignAvailability(c, 1, 0, "2026-11-04")).toBe("sin_bolsa");
    // #354: lo libre descuenta borradores en revisión y reservas; si no queda nada, bolsa agotada aunque no esté gastada.
    expect(campaignAvailability(c, 1, -500, "2026-11-04")).toBe("sin_bolsa");
    expect(campaignAvailability({ ...c, budget_cents: null }, 1, null, "2026-11-04")).toBe("abierta");
    expect(campaignAvailability(c, 1, 100000, "2027-01-01")).toBe("terminada");
    expect(campaignAvailability({ ...c, status: "paused" }, 0, 100000, "2026-11-04")).toBe("cerrada");
  });
});

describe("precio del creador: misma función en cliente y servidor (#32, #100, #112)", () => {
  const tiktok = { platform: "tiktok", median_views_30d: 5_000, verified: true, link_status: "linked" };
  const insta = { platform: "instagram", median_views_30d: 50_000, verified: true, link_status: "pending" };
  const manual = { platform: "youtube", median_views_30d: 900_000, verified: false, link_status: "pending" };
  it("el sugerido confirmado solo usa cuentas vinculadas; el orientativo, las medidas", () => {
    const p = creatorPricing([tiktok, insta, manual], "ES", DEFAULT_PRICING);
    expect(p.confirmed?.platform).toBe("tiktok");
    expect(p.estimated?.platform).toBe("instagram");
    expect(p.bounds).toEqual(priceBoundsEur(p.confirmed!.cents, DEFAULT_PRICING));
  });
  it("las cifras escritas a mano no dan sugerido", () => {
    const p = creatorPricing([manual], "ES", DEFAULT_PRICING);
    expect(p.confirmed).toBeNull();
    expect(p.estimated).toBeNull();
    expect(p.bounds).toEqual({ min: 10, max: 50 });
  });
  it("límites en euros enteros hacia dentro (#115)", () => {
    const b = priceBoundsEur(1550, { ...DEFAULT_PRICING, creator_min_pct: 50, creator_max_pct: 200 });
    expect(b).toEqual({ min: 8, max: 31 });
  });
  it("la cuenta principal es la de más views", () => {
    expect(pickPrimaryAccount([tiktok, insta])?.platform).toBe("instagram");
    expect(pickPrimaryAccount([tiktok, insta], { linkedOnly: true })?.platform).toBe("tiktok");
  });
  it("rango de propuesta por red: sin cuenta vinculada, el de por defecto; con ella, según sus views (#30)", () => {
    const camp = { suggested_min_cents: null, suggested_max_cents: null };
    const ig = proposalRangeFor([tiktok, insta], "ES", "instagram", camp, null, DEFAULT_PRICING);
    expect(ig).toMatchObject({ minCents: 1000, maxCents: 5000, confirmed: false });
    const tt = proposalRangeFor([tiktok, insta], "ES", "tiktok", camp, 99_900, DEFAULT_PRICING);
    expect(tt.confirmed).toBe(true);
    expect(tt.startCents).toBe(tt.maxCents); // el precio del perfil se acota al rango
  });
  it("el sugerido manual de Ritmya manda en los límites y en el rango de propuesta (#430)", () => {
    const camp = { suggested_min_cents: null, suggested_max_cents: null };
    const p = creatorPricing([tiktok, insta], "ES", DEFAULT_PRICING, 20_000);
    expect(p.manual).toBe(20_000);
    expect(p.bounds).toEqual(priceBoundsEur(20_000, DEFAULT_PRICING));
    expect(creatorPricing([tiktok, insta], "ES", DEFAULT_PRICING).manual).toBeNull();
    const tt = proposalRangeFor([tiktok, insta], "ES", "tiktok", camp, null, DEFAULT_PRICING, 20_000);
    expect(tt.suggestedCents).toBe(20_000);
    expect(tt.confirmed).toBe(true);
    expect(tt.minCents).toBeLessThanOrEqual(20_000);
    expect(tt.maxCents).toBeGreaterThanOrEqual(20_000);
    // Sin cuenta vinculada en esa red, el manual no basta: rango por defecto.
    expect(proposalRangeFor([tiktok, insta], "ES", "instagram", camp, null, DEFAULT_PRICING, 20_000)).toMatchObject({ minCents: 1000, maxCents: 5000, confirmed: false });
  });
  it("la medición usa el mínimo de vídeos configurado (#113)", () => {
    const now = new Date("2026-11-04T12:00:00Z");
    const videos = Array.from({ length: 5 }, (_, i) => ({ views: 1000 * (i + 1), publishedAt: new Date(now.getTime() - i * 86400000) }));
    expect(summarizeVideos(videos, { ...DEFAULT_PRICING, min_videos: 8 }, now).verified).toBe(false);
    expect(summarizeVideos(videos, { ...DEFAULT_PRICING, min_videos: 5 }, now).verified).toBe(true);
  });
});

describe("ranking: cada regla, su cálculo (#124)", () => {
  const base = { creator_id: "a", name: "A", avatar: null, videos: 3, on_time: 1, views_points: 7, campaigns_done: 1, warnings: 0, penalties: 0, streaks: 1 };
  it("suma lo que dicen las reglas", () => {
    const r = scoreRow(base);
    expect(r.points).toBe(3 * POINTS.approved_video + POINTS.on_time + 7 + POINTS.campaign_done + POINTS.streak_bonus);
  });
  it("con avisos no hay bonus de racha y restan", () => {
    const r = scoreRow({ ...base, warnings: 1, streaks: 0 });
    expect(r.points).toBe(3 * POINTS.approved_video + POINTS.on_time + 7 + POINTS.campaign_done + POINTS.warning);
    expect(r.strikes).toBe(1);
  });
});

describe("cobro a IBAN para todos; PayPal, próximamente (17/11/2026)", () => {
  const base = { fiscal_name: "Laura Pérez", tax_id: "12345678Z", address: "Calle Mayor 1", city: "Madrid", postal_code: "28001", country: "ES" as const, iban: "" };
  it("un particular también necesita IBAN: el email de PayPal ya no basta", () => {
    expect(fiscalSchema.safeParse({ ...base, kind: "particular", paypal_email: "laura@correo.com" }).success).toBe(false);
    expect(fiscalSchema.safeParse({ ...base, kind: "particular", iban: "ES9121000418450200051332" }).success).toBe(true);
  });
  it("autónomos y sociedades siguen necesitando IBAN", () => {
    expect(fiscalSchema.safeParse({ ...base, kind: "autonomo", paypal_email: "laura@correo.com" }).success).toBe(false);
    expect(fiscalSchema.safeParse({ ...base, kind: "autonomo", iban: "ES9121000418450200051332" }).success).toBe(true);
  });
  it("solo cobra sin factura quien eligió «particular»", () => {
    expect(invoiceFree({ kind: "particular" })).toBe(true);
    expect(invoiceFree({ kind: "empresa" })).toBe(false);
    // Sin tipo guardado cuenta como particular, igual que en SQL (fiscal_kind).
    expect(invoiceFree({})).toBe(true);
    expect(invoiceFree({ is_company: true })).toBe(false);
  });
});

describe("IBAN de Revolut: cobro sin comisión de transferencia (17/11/2026)", () => {
  it("reconoce Revolut por el código de entidad", () => {
    expect(isRevolutIban("LT12 3250 0123 4567 8901")).toBe(true);
    expect(isRevolutIban("ES12 1583 0001 1234 5678 9012")).toBe(true);
    expect(isRevolutIban("IE12REVO99036012345678")).toBe(true);
    expect(isRevolutIban("GB12REVO00996912345678")).toBe(true);
    expect(isRevolutIban("FR7628233000011234567890123")).toBe(true);
  });
  it("cualquier otro banco no es Revolut", () => {
    expect(isRevolutIban("ES9121000418450200051332")).toBe(false);
    expect(isRevolutIban("LT121000011101001000")).toBe(false);
    expect(isRevolutIban("")).toBe(false);
    expect(isRevolutIban(null)).toBe(false);
  });
});

describe("parseAnyVideoUrl (cualquier enlace del vídeo, 20/11/2026)", () => {
  it("un vídeo reconocible se normaliza como siempre", () => {
    expect(parseAnyVideoUrl("https://www.tiktok.com/@Pepe/video/7234567890123456789?x=1", "tiktok")).toMatchObject({ ok: true, recognized: true, key: "tiktok:7234567890123456789", handle: "pepe" });
  });
  it("lo que no se sabe leer ya no se guarda sin clave (M6): de la red o de otra web, se rechaza", () => {
    // Los carruseles de fotos de TikTok se reconocen desde el 06/12/2026 (A1, N2): con clave, para no repetirlos.
    expect(parseAnyVideoUrl("https://www.tiktok.com/@pepe/photo/7234567890123456789", "tiktok")).toMatchObject({ ok: true, recognized: true, platform: "tiktok", key: "tiktok:7234567890123456789", handle: "pepe", kind: "photo", url: "https://www.tiktok.com/@pepe/photo/7234567890123456789" });
    expect(parseAnyVideoUrl("https://www.tiktok.com/@pepe/live/7234567890123456789", "tiktok")).toMatchObject({ ok: false, error: expect.stringMatching(/tiktok\.com\/@usuario\/video/) });
    expect(parseAnyVideoUrl("drive.google.com/file/d/abc/view", "tiktok")).toMatchObject({ ok: false, error: "El enlace tiene que ser de un vídeo de TikTok." });
    expect(parseAnyVideoUrl("https://bit.ly/abc", "tiktok").ok).toBe(false);
    expect(parseAnyVideoUrl("http://ejemplo.com/v/1", "instagram")).toMatchObject({ ok: false, error: "El enlace tiene que ser de un vídeo de Instagram." });
    expect(parseAnyVideoUrl("https://www.instagram.com/laura/", "instagram")).toMatchObject({ ok: false, error: expect.stringMatching(/reel de Instagram/) });
  });
  it("las otras formas de TikTok llevan la clave del vídeo (M6): /v/…html, /embed/v2/, /embed/ y VIDEO en mayúsculas", () => {
    const id = "7300000000000000001";
    for (const u of [`https://m.tiktok.com/v/${id}.html`, `https://www.tiktok.com/embed/v2/${id}`, `https://www.tiktok.com/embed/${id}`]) {
      expect(parseAnyVideoUrl(u, "tiktok")).toMatchObject({ ok: true, key: `tiktok:${id}`, handle: null, url: `https://www.tiktok.com/embed/v2/${id}` });
    }
    expect(parseAnyVideoUrl(`https://www.tiktok.com/@Ana/VIDEO/${id}`, "tiktok")).toMatchObject({ ok: true, key: `tiktok:${id}`, handle: "ana", kind: "video", url: `https://www.tiktok.com/@ana/video/${id}` });
    expect(parseAnyVideoUrl(`https://www.tiktok.com/@ana/Photo/${id}`, "tiktok")).toMatchObject({ ok: true, kind: "photo" });
  });
  it("el @ vacío no es un usuario (L-V4)", () => {
    expect(parseVideoUrl("https://www.tiktok.com/@/video/7300000000000000001").ok).toBe(false);
    // Con la clave del vídeo y sin usuario: al enviarlo se le pone el de la cuenta vinculada.
    expect(parseAnyVideoUrl("https://www.tiktok.com/@/video/7300000000000000001", "tiktok")).toMatchObject({ ok: true, key: "tiktok:7300000000000000001", handle: null });
  });
  it("Instagram /share/ (M5): no se lee el token como usuario ni como shortcode", () => {
    expect(parseVideoUrl("https://www.instagram.com/share/reel/BAabc123xyz/")).toMatchObject({ ok: false, error: expect.stringMatching(/No hemos podido abrir ese enlace de Instagram/) });
    expect(parseAnyVideoUrl("https://www.instagram.com/share/reel/BAabc123xyz/", "instagram").ok).toBe(false);
    expect(() => normalizeHandle("instagram", "https://www.instagram.com/share/abc")).toThrow(HandleError);
  });
  it("otras formas que lee la verificación llevan la misma clave (auditoría post-Joan: no se cobra dos veces)", () => {
    expect(parseAnyVideoUrl("https://www.instagram.com/tv/CxYz12345/", "instagram")).toMatchObject({ ok: true, recognized: true, key: "instagram:CxYz12345" });
    expect(parseAnyVideoUrl("https://www.instagram.com/reel/CxYz12345/", "instagram")).toMatchObject({ ok: true, key: "instagram:CxYz12345" });
    expect(parseAnyVideoUrl("https://www.youtube.com/embed/dQw4w9WgXcQ", "youtube")).toMatchObject({ ok: true, recognized: true, key: "youtube:dQw4w9WgXcQ" });
    expect(parseAnyVideoUrl("https://music.youtube.com/watch?v=dQw4w9WgXcQ", "youtube")).toMatchObject({ ok: true, key: "youtube:dQw4w9WgXcQ" });
  });
  it("un enlace corto de TikTok sin abrir no vale: se pide el largo", () => {
    expect(parseAnyVideoUrl("https://vm.tiktok.com/ZMabc123/", "tiktok")).toMatchObject({ ok: false, error: expect.stringMatching(/enlace corto/) });
    expect(parseAnyVideoUrl("https://www.tiktok.com/t/ZTabc123/", "tiktok").ok).toBe(false);
  });
  it("no vale texto suelto ni un enlace de otra red", () => {
    expect(parseAnyVideoUrl("no es un enlace", "tiktok").ok).toBe(false);
    expect(parseAnyVideoUrl("", "tiktok").ok).toBe(false);
    expect(parseAnyVideoUrl("https://www.instagram.com/laura/", "tiktok")).toMatchObject({ ok: false, error: "El enlace tiene que ser de un vídeo de TikTok." });
  });
});

describe("espera tras cambiar el IBAN desde el admin y NIF oculto (auditoría 17/12/2026)", () => {
  it("72 h sin pagar desde que el admin cambia el IBAN", async () => {
    const { adminIbanHoldUntil } = await import("@/lib/creator/fiscal");
    const now = Date.parse("2026-12-17T12:00:00Z");
    expect(adminIbanHoldUntil({ iban_changed_by_admin_at: "2026-12-16T12:00:00Z" }, now)?.toISOString()).toBe("2026-12-19T12:00:00.000Z");
    expect(adminIbanHoldUntil({ iban_changed_by_admin_at: "2026-12-14T11:00:00Z" }, now)).toBeNull();
    expect(adminIbanHoldUntil({ iban: "ES12" }, now)).toBeNull();
    expect(adminIbanHoldUntil(null, now)).toBeNull();
  });
  it("el NIF se ve solo por el final", async () => {
    const { maskTaxId } = await import("@/lib/creator/fiscal");
    expect(maskTaxId("12345678Z")).toBe("···78Z");
    expect(maskTaxId("")).toBe("—");
  });
});
