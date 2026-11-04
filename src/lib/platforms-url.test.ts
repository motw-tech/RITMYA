import { describe, expect, it } from "vitest";
import { platformFromUrl, viewOnLabel } from "@/lib/platforms";

describe("red de un enlace (#347)", () => {
  it("detecta la red por el dominio", () => {
    expect(platformFromUrl("https://www.tiktok.com/@a/video/1")).toBe("tiktok");
    expect(platformFromUrl("https://vm.tiktok.com/ZM123/")).toBe("tiktok");
    expect(platformFromUrl("https://www.instagram.com/reel/abc/")).toBe("instagram");
    expect(platformFromUrl("https://youtu.be/xyz")).toBe("youtube");
    expect(platformFromUrl("https://www.youtube.com/shorts/xyz")).toBe("youtube");
    expect(platformFromUrl("https://example.com/tiktok.com")).toBeNull();
    expect(platformFromUrl(null)).toBeNull();
  });

  it("texto del enlace", () => {
    expect(viewOnLabel("https://www.instagram.com/reel/abc/")).toBe("Ver en Instagram");
    expect(viewOnLabel("https://youtu.be/xyz")).toBe("Ver en YouTube");
    expect(viewOnLabel("https://example.com/v")).toBe("Ver publicación");
  });
});
