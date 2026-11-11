import { describe, expect, it } from "vitest";
import { profileSummaryText, summarizeTikTokProfile } from "@/lib/profile-summary";

const now = new Date("2026-11-11T12:00:00Z");
const day = (n: number) => new Date(now.getTime() - n * 86400000).toISOString();
const video = (o: { views: number; likes?: number; days: number; original?: boolean; dur?: number; tags?: string[] }) => ({
  playCount: o.views,
  diggCount: o.likes ?? Math.round(o.views * 0.08),
  commentCount: 0,
  shareCount: 0,
  createTimeISO: day(o.days),
  videoMeta: { duration: o.dur ?? 20 },
  musicMeta: { musicOriginal: o.original ?? false },
  hashtags: (o.tags ?? []).map((name) => ({ name })),
});

describe("resumen anónimo del perfil para el artista", () => {
  it("frecuencia, engagement, mejor vídeo, canciones, duración y temas", () => {
    const raw = [
      video({ views: 10_000, days: 2, tags: ["baile", "fyp", "laurita"] }),
      video({ views: 20_000, days: 5, tags: ["baile", "humor"] }),
      video({ views: 1_200_000, days: 12, tags: ["humor", "laurita"] }),
      video({ views: 8_000, days: 40, original: true, dur: 30, tags: ["baile"] }),
    ];
    const s = summarizeTikTokProfile(raw, "laurita", now)!;
    expect(s.videosLast30).toBe(3);
    expect(s.engagementPct).toBe(8);
    expect(s.bestViews).toBe(1_200_000);
    expect(s.musicPct).toBe(75);
    expect(s.durationSecs).toBe(20);
    // Sin #fyp (genérico) ni #laurita (su nombre).
    expect(s.topics).toEqual(["baile", "humor"]);
    expect(profileSummaryText(s)).toBe("Publica 3 vídeos al mes · engagement del 8 % · su mejor vídeo, 1,2 M views · usa canciones en el 75 % de sus vídeos · vídeos de unos 20 s · suele hablar de #baile #humor.");
  });

  it("sin vídeos leídos no hay resumen", () => {
    expect(summarizeTikTokProfile(null, "x", now)).toBeNull();
    expect(summarizeTikTokProfile([], "x", now)).toBeNull();
    expect(profileSummaryText(null)).toBeNull();
  });

  it("muchos vídeos al mes se cuentan por semana", () => {
    const raw = Array.from({ length: 13 }, (_, i) => video({ views: 5000, days: i * 2 }));
    expect(profileSummaryText(summarizeTikTokProfile(raw, "x", now))).toMatch(/^Publica unos 3 vídeos a la semana/);
  });
});
