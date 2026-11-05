import { describe, expect, it } from "vitest";
import { contentDisposition, csvResponse } from "./csv";

describe("contentDisposition (I12)", () => {
  it("conserva los acentos en filename* y deja un nombre ASCII de respaldo", () => {
    const h = contentDisposition("videos-Campaña Verano «2026».csv");
    expect(h).toContain(`filename="videos-Campana_Verano_2026_.csv"`);
    expect(h).toContain("filename*=UTF-8''videos-Campa%C3%B1a%20Verano%20%C2%AB2026%C2%BB.csv");
  });

  it("no deja comillas ni barras que rompan la cabecera", () => {
    const h = contentDisposition('a"b/c\\d.csv');
    expect(h.startsWith(`attachment; filename="a_b_c_d.csv"`)).toBe(true);
  });

  it("csvResponse la usa", () => {
    expect(csvResponse("vídeos.csv", "x").headers.get("content-disposition")).toContain("filename*=UTF-8''v%C3%ADdeos.csv");
  });
});
