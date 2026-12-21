import { describe, expect, it } from "vitest";
import { COLLAB_STAGES, hoursLeftText, pieceLabel, stageClock } from "@/lib/collab";

const base = { collab_stage: "draft", stage_due_at: null as string | null, stage_expired_at: null as string | null, stage_extended: false };
const now = new Date("2026-12-22T10:00:00Z");

describe("colaboraciones con pasos (bloque 6b)", () => {
  it("macro: borrador y publicar; música: guion, borrador y publicar", () => {
    expect(COLLAB_STAGES.macro).toEqual(["draft", "publish"]);
    expect(COLLAB_STAGES.music).toEqual(["script", "draft", "publish"]);
  });
  it("sin pasos, nada que enseñar", () => {
    expect(stageClock({ ...base, collab_stage: null }, now)).toEqual({ kind: "none" });
  });
  it("mientras el artista revisa, no corre plazo", () => {
    expect(stageClock(base, now).kind).toBe("reviewing");
  });
  it("plazo en marcha, con aviso en las últimas 4 h", () => {
    const far = stageClock({ ...base, stage_due_at: "2026-12-23T08:00:00Z" }, now);
    expect(far).toMatchObject({ kind: "running", hoursLeft: 22, soon: false });
    const near = stageClock({ ...base, stage_due_at: "2026-12-22T13:00:00Z" }, now);
    expect(near).toMatchObject({ kind: "running", hoursLeft: 3, soon: true });
  });
  it("vencido: se cancela sola 24 h después si el artista no decide", () => {
    const c = stageClock({ ...base, stage_due_at: "2026-12-22T08:00:00Z", stage_expired_at: "2026-12-22T08:30:00Z" }, now);
    expect(c).toEqual({ kind: "expired", extended: false, cancelAt: "2026-12-23T08:30:00.000Z" });
    expect(stageClock({ ...base, stage_due_at: "2026-12-22T09:00:00Z" }, now).kind).toBe("expired");
  });
  it("campaña en pausa: el plazo no corre", () => {
    expect(stageClock({ ...base, stage_due_at: "2026-12-22T09:00:00Z" }, now, true)).toEqual({ kind: "paused" });
    expect(stageClock(base, now, true).kind).toBe("reviewing");
  });
  it("texto del tiempo que queda", () => {
    expect(hoursLeftText(5)).toBe("Quedan 5 h");
    expect(hoursLeftText(1)).toBe("Queda menos de 1 h");
  });
});

describe("pieceLabel (pregunta 9: cada vídeo con su guion y su borrador)", () => {
  it("solo con varios vídeos", () => {
    expect(pieceLabel(1, 1)).toBeNull();
    expect(pieceLabel(1, null)).toBeNull();
    expect(pieceLabel(2, 3)).toBe("Vídeo 2 de 3");
    expect(pieceLabel(5, 3)).toBe("Vídeo 3 de 3");
  });
});
