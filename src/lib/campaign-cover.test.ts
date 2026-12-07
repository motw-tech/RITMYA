import { describe, expect, it } from "vitest";
import { isCampaignCoverPath, isFreshCoverPath } from "@/lib/campaign-cover";

describe("portada de campaña: ruta recién subida (auditoría post-Joan)", () => {
  const now = Date.UTC(2026, 11, 6, 12, 0, 0);
  it("solo vale una ruta preparada en las dos últimas horas", () => {
    expect(isFreshCoverPath("campaigns/20261206113000-abcdef12-portada.png", now)).toBe(true);
    expect(isFreshCoverPath("campaigns/20261206100100-abcdef12-portada.png", now)).toBe(true);
    // Una portada de hace días (la que ya usa otra campaña) no se confirma ni se borra.
    expect(isFreshCoverPath("campaigns/20261201090000-abcdef12-portada.png", now)).toBe(false);
    expect(isFreshCoverPath("campaigns/20261206130500-abcdef12-portada.png", now)).toBe(false);
    expect(isFreshCoverPath("otra/20261206113000-abcdef12-portada.png", now)).toBe(false);
  });
  it("la forma de la ruta sigue igual", () => {
    expect(isCampaignCoverPath("campaigns/20261206113000-abcdef12-portada.png")).toBe(true);
    expect(isCampaignCoverPath("campaigns/../x.png")).toBe(false);
  });
});
