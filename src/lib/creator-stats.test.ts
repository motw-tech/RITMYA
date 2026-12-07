import { describe, expect, it } from "vitest";
import { manualReadBase, nextStatsRefresh } from "@/lib/creator-stats";

// «Actualizar cifras» una vez cada 7 días (C4): el plazo cuenta desde cualquier lectura a mano de esa red, sea el @ que
// sea y aunque se haya desvinculado entretanto.
describe("manualReadBase (C4)", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  it("primera vinculación sin fila: se permite", () => {
    expect(manualReadBase(null, false)).toBeNull();
    expect(nextStatsRefresh(manualReadBase(undefined, true), 7, now)).toBeNull();
  });
  it("otro @ (A→B→A o desvincular y volver a vincular): cuenta la última lectura a mano", () => {
    const acc = { manual_read_at: "2026-12-05T10:00:00Z", measured_at: "2026-12-06T10:00:00Z" };
    expect(manualReadBase(acc, false)).toBe("2026-12-05T10:00:00Z");
    expect(nextStatsRefresh(manualReadBase(acc, false), 7, now)).toBe("2026-12-12T10:00:00.000Z");
  });
  it("la misma cuenta: la más reciente entre la lectura a mano y la última medición", () => {
    expect(manualReadBase({ manual_read_at: "2026-12-05T10:00:00Z", measured_at: "2026-12-06T10:00:00Z" }, true)).toBe("2026-12-06T10:00:00Z");
    expect(manualReadBase({ manual_read_at: "2026-12-06T10:00:00Z", measured_at: "2026-12-01T10:00:00Z" }, true)).toBe("2026-12-06T10:00:00Z");
  });
  it("otro @ sin lecturas a mano guardadas (cuentas de antes): se permite", () => {
    expect(manualReadBase({ manual_read_at: null, measured_at: "2026-12-06T10:00:00Z" }, false)).toBeNull();
  });
  it("pasado el plazo, ya se puede", () => {
    expect(nextStatsRefresh(manualReadBase({ manual_read_at: "2026-11-20T10:00:00Z" }, false), 7, now)).toBeNull();
  });
});
