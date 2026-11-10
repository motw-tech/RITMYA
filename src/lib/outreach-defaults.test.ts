import { describe, expect, it } from "vitest";
import { emailInText, renderOutreach } from "@/lib/outreach-defaults";

describe("emailInText (email de contacto en la bio)", () => {
  it("saca el primer email y lo pasa a minúsculas", () => {
    expect(emailInText("Cantante 🎤 Colabs: Laura.Music@Gmail.com")).toBe("laura.music@gmail.com");
  });
  it("entiende «(at)» y «[arroba]»", () => {
    expect(emailInText("contacto laura (at) gmail (dot) com")).toBe("laura@gmail.com");
    expect(emailInText("laura[arroba]hotmail.es")).toBe("laura@hotmail.es");
  });
  it("sin email devuelve null", () => {
    expect(emailInText("Vídeos de música · Madrid")).toBeNull();
    expect(emailInText(null)).toBeNull();
    expect(emailInText("prueba@example.com")).toBeNull();
  });
  it("no se traga el punto final de la frase", () => {
    expect(emailInText("Escríbeme a hola@laura.es.")).toBe("hola@laura.es");
  });
});

describe("renderOutreach (marcadores)", () => {
  it("sustituye los marcadores conocidos y deja vacíos los que faltan", () => {
    expect(renderOutreach("Hola {nombre} (@{handle}), {seguidores} · {otro}", { nombre: "Laura", handle: "laura" })).toBe("Hola Laura (@laura),  · {otro}");
  });
});

describe("normalizeTikTokHandle", () => {
  it("acepta @usuario, URL y mayúsculas", async () => {
    const { normalizeTikTokHandle } = await import("@/lib/outreach-defaults");
    expect(normalizeTikTokHandle("@Laura.Canta")).toBe("laura.canta");
    expect(normalizeTikTokHandle("https://www.tiktok.com/@laura.canta?lang=es")).toBe("laura.canta");
    expect(normalizeTikTokHandle("laura canta")).toBeNull();
  });
});
