import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { legalVersion } from "./terms-version";

const all = { aviso: "a", privacidad: "p", cookies: "c", terminos: "t", "terminos-artistas": "ta" };

describe("legalVersion", () => {
  it("dos publicaciones el mismo día son versiones distintas", () => {
    const a = legalVersion({ updated_at: "2026-11-10", version: "2026-11-10T09:00:00.000Z", sections: all }, "2026-11-01");
    const b = legalVersion({ updated_at: "2026-11-10", version: "2026-11-10T17:30:00.000Z", sections: all }, "2026-11-01");
    expect(a).toBe("2026-11-10T09:00:00.000Z");
    expect(b).not.toBe(a);
  });
  it("textos guardados sin version: la fecha, compatible con las aceptaciones antiguas", () => {
    expect(legalVersion({ updated_at: "2026-11-10", sections: all }, "2026-11-01")).toBe("2026-11-10");
  });
  it("una version que no es de la misma fecha se ignora", () => {
    expect(legalVersion({ updated_at: "2026-11-10", version: "2026-10-01T00:00:00.000Z", sections: all }, "2026-11-01")).toBe("2026-11-10");
  });
  it("textos por defecto más recientes: su fecha", () => {
    expect(legalVersion({ updated_at: "2026-11-10", version: "2026-11-10T09:00:00.000Z", sections: { ...all, cookies: "" } }, "2026-12-01")).toBe("2026-12-01");
  });
});

describe("aviso legal sin titular (salud del sistema)", async () => {
  const { legalHolderCheck } = await import("./health-checks");
  it("avisa si faltan nombre o NIF", () => {
    expect(legalHolderCheck({ holder_name: "", holder_nif: "" }).ok).toBe(false);
    expect(legalHolderCheck({ holder_name: "Ritmya SL", holder_nif: " " }).detail).toMatch(/NIF/);
    expect(legalHolderCheck({ holder_name: "Ritmya SL", holder_nif: "B12345678" }).ok).toBe(true);
  });
});

describe("legalVersion de madrugada (hora de Madrid)", () => {
  it("publicada a las 00:20 de Madrid (23:20 UTC del día anterior) conserva la versión exacta", () => {
    const v = legalVersion({ updated_at: "2026-12-02", version: "2026-12-01T23:20:00.000Z", sections: all }, "2026-11-01");
    expect(v).toBe("2026-12-01T23:20:00.000Z");
    const w = legalVersion({ updated_at: "2026-12-02", version: "2026-12-01T23:50:00.000Z", sections: all }, "2026-11-01");
    expect(w).not.toBe(v);
  });

  it("una versión de otro día sigue valiendo como la fecha", () => {
    expect(legalVersion({ updated_at: "2026-12-02", version: "2026-11-20T10:00:00.000Z", sections: all }, "2026-11-01")).toBe("2026-12-02");
  });
});
