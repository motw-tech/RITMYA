import { describe, expect, it } from "vitest";
import { hashtagsField, tagsText } from "@/lib/campaign-form";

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
