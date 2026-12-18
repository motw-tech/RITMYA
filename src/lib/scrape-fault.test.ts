import { describe, expect, it, vi } from "vitest";

// Un fallo del medidor (sin créditos, caído) no gasta las lecturas del día del creador; un perfil que no vale, sí.
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
const { AccountError, scrapeFailedOnOurSide } = await import("@/lib/metrics");
const { ScrapeError } = await import("@/lib/scraping/errors");

describe("scrapeFailedOnOurSide", () => {
  it("el medidor sin créditos, sin configurar o dando de alta la cuenta es fallo nuestro", () => {
    expect(scrapeFailedOnOurSide(new Error('Chartex 402: {"code":"insufficient_credits"}'))).toBe(true);
    expect(scrapeFailedOnOurSide(new ScrapeError("x", "no_token"))).toBe(true);
    expect(scrapeFailedOnOurSide(new ScrapeError("x", "actor_failed"))).toBe(true);
    expect(scrapeFailedOnOurSide(new ScrapeError("x", "pending"))).toBe(true);
  });
  it("un perfil sin vídeos, un usuario mal escrito o una cuenta ya vinculada sí cuentan", () => {
    expect(scrapeFailedOnOurSide(new ScrapeError("x", "no_data"))).toBe(false);
    expect(scrapeFailedOnOurSide(new ScrapeError("x", "bad_handle"))).toBe(false);
    expect(scrapeFailedOnOurSide(new AccountError("x"))).toBe(false);
  });
});
