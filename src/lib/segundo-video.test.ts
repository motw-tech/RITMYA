import { describe, expect, it } from "vitest";
import { isOverdue, videoDue } from "@/lib/campaign-rules";
import { maxVideosFor, reservationLeft } from "@/lib/creator/rules";
import { heldReasonAdmin, isHeld, videoMoneyView } from "@/lib/creator/video-money";

const vids = (...status: string[]) => status.map((s) => ({ status: s }));

describe("otro vídeo para quien ya está dentro (videos_allowed, 29/12/2026)", () => {
  it("con uno pactado, la regla de siempre", () => {
    expect(videoDue({}, [])).toBe(true);
    expect(videoDue({ videos_allowed: 1 }, vids("rejected", "cancelled"))).toBe(true);
    expect(videoDue({ videos_allowed: 1 }, vids("submitted"))).toBe(false);
    expect(videoDue({ videos_allowed: 1 }, vids("changes_requested"))).toBe(false);
  });
  it("con más, cuenta los entregados sin los sustituidos", () => {
    expect(videoDue({ videos_allowed: 2 }, vids("approved"))).toBe(true);
    expect(videoDue({ videos_allowed: 2 }, vids("approved", "replaced"))).toBe(true);
    expect(videoDue({ videos_allowed: 2 }, vids("approved", "submitted"))).toBe(false);
  });
  it("el plazo, el máximo y la reserva valen para el que falta", () => {
    const app = { status: "accepted", deadline_at: "2026-01-01T00:00:00Z", videos_allowed: 2 };
    expect(isOverdue(app, vids("approved"), new Date("2026-01-02"), "active")).toBe(true);
    expect(isOverdue({ ...app, videos_allowed: 1 }, vids("approved"), new Date("2026-01-02"), "active")).toBe(false);
    expect(maxVideosFor(1, app)).toBe(2);
    expect(maxVideosFor(3, app)).toBe(3);
    expect(maxVideosFor(null, app)).toBeNull();
    expect(reservationLeft(app, vids("approved"))).toBe(true);
    expect(reservationLeft(app, vids("approved", "submitted"))).toBe(false);
  });
});

describe("dinero de cada vídeo (creator_video_money)", () => {
  it("lo retenido no se enseña como «en tu cartera» y lleva su motivo", () => {
    expect(videoMoneyView("wallet")?.label).toContain("cartera");
    for (const s of ["held_missing", "held_account"]) {
      expect(isHeld(s)).toBe(true);
      expect(videoMoneyView(s)).toMatchObject({ label: "Retenido", why: expect.any(String) });
      expect(heldReasonAdmin(s)).toMatch(/^Retenido: /);
    }
    expect(videoMoneyView("none")).toBeNull();
    expect(videoMoneyView("otro")).toBeNull();
    expect(heldReasonAdmin("wallet")).toBeNull();
  });
});
