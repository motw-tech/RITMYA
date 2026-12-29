import { describe, expect, it } from "vitest";
import { campaignContentRow, campaignContentSchema, campaignDiff, hashtagsField, parseFormatBriefs, soundFor, tagsText } from "@/lib/campaign-form";

describe("hashtags y/o menciones obligatorias (16/11/2026)", () => {
  it("guarda los hashtags sin # y las menciones con @ en minúsculas, sin repetir", () => {
    expect(hashtagsField.parse("#Canción @ANMI.music, #Canción tour @@gold_music")).toEqual(["Canción", "@anmi.music", "tour", "@gold_music"]);
    expect(hashtagsField.parse("")).toEqual([]);
  });
  it("rechaza menciones y hashtags no válidos", () => {
    expect(hashtagsField.safeParse("@con espacio-raro!").success).toBe(false);
    expect(hashtagsField.safeParse("#a-b").success).toBe(false);
  });
  it("se enseñan con su símbolo", () => {
    expect(tagsText(["cancion", "@anmi.music"])).toBe("#cancion @anmi.music");
    expect(tagsText(null)).toBe("");
  });
});

describe("instrucciones por formato y quién participa", () => {
  it("lee el JSON del formulario y guarda solo los formatos elegidos", () => {
    const p = campaignContentSchema.safeParse({ name: "Prueba", formats: "dance_trend,lipsync", format_briefs: JSON.stringify({ dance_trend: { brief: " Baila el estribillo ", video_url: "tiktok.com/@a/video/1" }, lipsync: { brief: "", video_url: "" }, photo_trend: { brief: "fuera" } }), target_gender: "female", target_cities: "Bilbao,Madrid" });
    expect(p.success).toBe(true);
    const row = campaignContentRow(p.data!);
    expect(row.format_briefs).toEqual({ dance_trend: { brief: "Baila el estribillo", video_url: "https://tiktok.com/@a/video/1" } });
    expect(row.target_gender).toBe("female");
    expect(row.target_cities).toEqual(["Madrid", "Bilbao"]);
  });

  it("rechaza ciudades y géneros que no están en la lista", () => {
    expect(campaignContentSchema.safeParse({ name: "Prueba", formats: "lipsync", target_cities: "Lugo" }).success).toBe(false);
    expect(campaignContentSchema.safeParse({ name: "Prueba", formats: "lipsync", target_gender: "nadie" }).success).toBe(false);
  });

  it("sonido por formato: solo sonidos de TikTok y, sin uno propio, el de la campaña (29/12/2026)", () => {
    const parse = (sound_url: string) => campaignContentSchema.safeParse({ name: "Prueba", formats: "photo_trend,lipsync", format_briefs: JSON.stringify({ photo_trend: { sound_url } }) });
    const p = parse("tiktok.com/music/x-1");
    if (!p.success) throw new Error("no válido");
    const row = campaignContentRow(p.data);
    expect(row.format_briefs).toEqual({ photo_trend: { sound_url: "https://tiktok.com/music/x-1" } });
    const c = { sound_url: "https://www.tiktok.com/music/general-2", format_briefs: row.format_briefs };
    expect(soundFor(c, "photo_trend")).toBe("https://tiktok.com/music/x-1");
    expect(soundFor(c, "lipsync")).toBe(c.sound_url);
    expect(soundFor(c, null)).toBe(c.sound_url);
    expect(parse("").success).toBe(true);
    expect(parse("https://open.spotify.com/x").success).toBe(false);
    expect(parse("https://www.tiktok.com/@a/video/7312345678901234567").success).toBe(false);
  });
  it("parseFormatBriefs tolera basura", () => {
    expect(parseFormatBriefs(null)).toEqual({});
    expect(parseFormatBriefs("no json")).toEqual({});
  });

  it("el diff compara objetos sin depender del orden de las claves", () => {
    const a = { format_briefs: { lipsync: { brief: "x" }, dance_trend: { video_url: "u", brief: "y" } } };
    const b = { format_briefs: { dance_trend: { brief: "y", video_url: "u" }, lipsync: { brief: "x" } } };
    expect(campaignDiff(a, b, ["format_briefs"])).toEqual({});
    expect(Object.keys(campaignDiff(a, { format_briefs: {} }, ["format_briefs"]))).toEqual(["format_briefs"]);
  });
});
