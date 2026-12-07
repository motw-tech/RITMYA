import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));

import { campaignRulesProblems, durationProblem, firstProblem, isTikTokPostUrl, isTikTokUrl, maxCampaignEnd, SOUND_IS_POST } from "@/lib/campaign-form";
import { changeRequestError } from "@/lib/campaign-rules";
import { DEFAULT_CAMPAIGN_FLOW, parseCampaignFlow } from "@/lib/campaign-settings";
import { nextStatsRefresh, staleStatsBefore, statsEveryText } from "@/lib/creator-stats";
import { PRIZE_WAIT_TEXT, prizeQualifies, prizeRuleText, prizeWaitText, ratioText } from "@/lib/prizes";

// Fase 5 de la auditoría de Joan (06/12/2026): reglas de campaña y precio.

describe("A4: sound de TikTok, artista, canción y presupuesto mínimo", () => {
  it("solo enlaces de tiktok.com (con o sin protocolo, también los cortos)", () => {
    expect(isTikTokUrl("https://www.tiktok.com/music/Cancion-7480000000000000000")).toBe(true);
    expect(isTikTokUrl("tiktok.com/music/x-1")).toBe(true);
    expect(isTikTokUrl("https://vm.tiktok.com/ZMabc123/")).toBe(true);
    expect(isTikTokUrl("https://open.spotify.com/track/1")).toBe(false);
    expect(isTikTokUrl("https://tiktok.com.evil.example/music/1")).toBe(false);
    expect(isTikTokUrl("https://nottiktok.com/music/1")).toBe(false);
    expect(isTikTokUrl("")).toBe(false);
    expect(isTikTokUrl(null)).toBe(false);
  });

  const ok = { sound_url: "https://www.tiktok.com/music/x-1", artist_name: "Anmi", song_title: "Oro", budget_eur: 500 };

  it("todo bien: sin errores", () => {
    expect(campaignRulesProblems(ok, { minBudgetEur: 500, requireBudget: true })).toEqual({});
  });

  it("cada campo con su error", () => {
    const p = campaignRulesProblems({ sound_url: "https://youtube.com/x", artist_name: " ", song_title: "", budget_eur: 499 }, { minBudgetEur: 500, requireBudget: true });
    expect(Object.keys(p).sort()).toEqual(["artist_name", "budget_eur", "song_title", "sound_url"]);
    expect(p.budget_eur).toContain("500 €");
    expect(p.sound_url).toContain("TikTok");
    expect(firstProblem(p)).toBeTruthy();
    expect(firstProblem({})).toBeNull();
  });

  it("presupuesto: obligatorio solo si se pide; 0 = sin mínimo", () => {
    expect(campaignRulesProblems({ ...ok, budget_eur: null }, { minBudgetEur: 500, requireBudget: false })).toEqual({});
    expect(campaignRulesProblems({ ...ok, budget_eur: null }, { minBudgetEur: 500, requireBudget: true }).budget_eur).toContain("mínimo 500 €");
    expect(campaignRulesProblems({ ...ok, budget_eur: 100 }, { minBudgetEur: 0, requireBudget: true })).toEqual({});
    expect(campaignRulesProblems({ ...ok, budget_eur: 1000 }, { minBudgetEur: 1000, requireBudget: true })).toEqual({});
  });

  it("al editar, lo que no cambia no se vuelve a comprobar", () => {
    const old = { sound_url: "https://open.spotify.com/x", artist_name: "", song_title: "Oro", budget_eur: 250 };
    expect(campaignRulesProblems({ ...old }, { minBudgetEur: 500, requireBudget: true, previous: old })).toEqual({});
    expect(Object.keys(campaignRulesProblems({ ...old, budget_eur: 300 }, { minBudgetEur: 500, requireBudget: true, previous: old }))).toEqual(["budget_eur"]);
    expect(Object.keys(campaignRulesProblems({ ...old, sound_url: "https://x.com/y" }, { minBudgetEur: 500, requireBudget: true, previous: old }))).toEqual(["sound_url"]);
  });
});

describe("A6/N9: un mes como mucho", () => {
  it("inicio + 1 mes − 1 día, como Postgres", () => {
    expect(maxCampaignEnd("2026-12-06")).toBe("2027-01-05");
    expect(maxCampaignEnd("2027-01-31")).toBe("2027-02-27");
    expect(maxCampaignEnd("2028-01-31")).toBe("2028-02-28");
    expect(maxCampaignEnd("2026-03-01")).toBe("2026-03-31");
    expect(maxCampaignEnd(null)).toBeNull();
    expect(maxCampaignEnd("06/12/2026")).toBeNull();
  });

  it("problema de duración (las macro, aparte)", () => {
    expect(durationProblem("2026-12-06", "2027-01-05")).toBeNull();
    expect(durationProblem("2026-12-06", "2027-01-06")).toContain("05/01/2027");
    expect(durationProblem("2026-12-06", "2027-03-01", "macro")).toBeNull();
    expect(durationProblem(null, "2027-01-06")).toBeNull();
  });

  it("una campaña normal publicada no se queda sin fin ni pasa del mes", () => {
    const c = { start_date: "2026-12-06", end_date: "2027-01-05", suggested_min_cents: null, suggested_max_cents: null, max_creators: null, delivery_days: null };
    expect(changeRequestError({ ...c, end_date: null }, 0, true, "2026-12-06")).toContain("fecha de fin");
    expect(changeRequestError({ ...c, end_date: null, kind: "macro" }, 0, true, "2026-12-06")).toBeNull();
    expect(changeRequestError({ ...c, end_date: "2027-01-10" }, 0, true, "2026-12-06")).toContain("como mucho un mes");
    expect(changeRequestError(c, 0, true, "2026-12-06")).toBeNull();
  });
});

describe("C5/A6: umbral de ×1,1 en los premios", () => {
  it("entra con al menos 1,1× (redondeado como en SQL) y nunca sin views", () => {
    expect(prizeQualifies(1.1)).toBe(true);
    expect(prizeQualifies(1.09999)).toBe(true);
    expect(prizeQualifies(1.0999)).toBe(false);
    expect(prizeQualifies(1.05)).toBe(false);
    expect(prizeQualifies(2.5)).toBe(true);
    expect(prizeQualifies(0, 0)).toBe(false);
    expect(prizeQualifies(0.3, 0)).toBe(true);
    expect(prizeQualifies(null)).toBe(false);
  });

  it("textos con el umbral y los días de Parámetros", () => {
    expect(ratioText(1.1)).toBe("1,10×");
    expect(ratioText(1.15)).toBe("1,15×");
    expect(prizeRuleText(1.1)).toContain("1,10×");
    expect(prizeRuleText(0)).toBe("");
    expect(prizeWaitText("awaiting_measure", 3)).toContain("3 días después del cierre");
    expect(prizeWaitText("open", 1)).toContain("1 día después");
    expect(prizeWaitText(null)).toBeNull();
    expect(prizeWaitText("otra")).toBeNull();
    expect(PRIZE_WAIT_TEXT.awaiting_measure).toBe(prizeWaitText("awaiting_measure", 3));
  });
});

describe("C4: cifras del creador cada 7 días", () => {
  const now = Date.parse("2026-12-06T10:00:00Z");
  it("a mano, como mucho una vez en el plazo", () => {
    expect(nextStatsRefresh("2026-12-03T10:00:00Z", 7, now)).toBe("2026-12-10T10:00:00.000Z");
    expect(nextStatsRefresh("2026-11-29T10:00:00Z", 7, now)).toBeNull();
    expect(nextStatsRefresh(null, 7, now)).toBeNull();
    expect(nextStatsRefresh("no es fecha", 7, now)).toBeNull();
  });
  it("textos y fecha límite de la tarea", () => {
    expect(statsEveryText(7)).toBe("cada semana");
    expect(statsEveryText(1)).toBe("cada día");
    expect(statsEveryText(10)).toBe("cada 10 días");
    expect(staleStatsBefore(7, now)).toBe("2026-11-29T10:00:00.000Z");
    expect(staleStatsBefore(0, now)).toBe("2026-12-05T10:00:00.000Z");
  });
});

describe("parámetros nuevos (Admin → Parámetros)", () => {
  it("valores por defecto y pago al aprobar", () => {
    expect(DEFAULT_CAMPAIGN_FLOW).toMatchObject({ pay_on: "approval", min_budget_eur: 500, prize_min_ratio: 1.1, prize_settle_days: 3, block_below_range: true, stats_refresh_days: 7 });
    expect(parseCampaignFlow(null)).toMatchObject({ pay_on: "approval", min_budget_eur: 500, block_below_range: true });
  });
  it("lee y recorta lo guardado", () => {
    const f = parseCampaignFlow({ min_budget_eur: 750, prize_min_ratio: 1.25, prize_settle_days: 99, block_below_range: false, stats_refresh_days: 0 });
    expect(f.min_budget_eur).toBe(750);
    expect(f.prize_min_ratio).toBe(1.25);
    expect(f.prize_settle_days).toBe(30);
    expect(f.block_below_range).toBe(false);
    expect(f.stats_refresh_days).toBe(1);
  });
});

describe("sound: el sonido, no una publicación (A13)", () => {
  it("rechaza enlaces de vídeo o de fotos de TikTok", () => {
    expect(isTikTokPostUrl("https://www.tiktok.com/@ana/video/7312345678901234567")).toBe(true);
    expect(isTikTokPostUrl("tiktok.com/@ana/photo/7312345678901234567")).toBe(true);
    expect(isTikTokPostUrl("https://www.tiktok.com/music/Cancion-7312345678901234567")).toBe(false);
    expect(isTikTokPostUrl("https://vm.tiktok.com/ZMabc/")).toBe(false);
    const p = campaignRulesProblems({ sound_url: "https://www.tiktok.com/@ana/video/7312345678901234567", artist_name: "A", song_title: "B", budget_eur: 500 }, { minBudgetEur: 500, requireBudget: true });
    expect(p.sound_url).toBe(SOUND_IS_POST);
  });
});
