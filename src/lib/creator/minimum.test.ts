import { describe, expect, it } from "vitest";
import { canSubmitProfile, creatorMinimumStatus, DEFAULT_CREATOR_MINIMUM, minimumCheckLabel, minimumMessage, minimumSentence, minimumSubmitError, parseCreatorMinimum, type MinimumAccount } from "./minimum";

const tiktok = (o: Partial<MinimumAccount> = {}): MinimumAccount => ({ platform: "tiktok", handle: "yo", followers: 12000, median_views_30d: 15000, verified: true, raw: [{}], link_status: "pending", ...o });

describe("mínimo para entrar (TikTok)", () => {
  it("por defecto 10.000 seguidores y 10.000 views de mediana", () => {
    expect(DEFAULT_CREATOR_MINIMUM).toEqual({ min_followers: 10000, min_avg_views: 10000 });
  });

  it("sin TikTok (o quitado) pide añadirlo; Instagram y YouTube no cuentan", () => {
    expect(creatorMinimumStatus([]).status).toBe("no_tiktok");
    expect(creatorMinimumStatus([{ ...tiktok(), platform: "instagram" }, { ...tiktok(), platform: "youtube" }]).status).toBe("no_tiktok");
    expect(creatorMinimumStatus([tiktok({ link_status: "unlinked" })]).status).toBe("no_tiktok");
  });

  it("cifras escritas a mano o sin leer: espera, no rechazo", () => {
    expect(creatorMinimumStatus([tiktok({ verified: false, raw: null, followers: 900000, median_views_30d: 900000 })]).status).toBe("pending");
    expect(creatorMinimumStatus([tiktok({ followers: null })]).status).toBe("pending");
    expect(creatorMinimumStatus([tiktok({ median_views_30d: null })]).status).toBe("pending");
  });

  it("medida por Apify aunque tenga pocos vídeos (verified = false) cuenta como leída", () => {
    const r = creatorMinimumStatus([tiktok({ verified: false, raw: [{}] })]);
    expect(r.status).toBe("ok");
  });

  it("confirmada por el equipo (verified sin raw) cuenta como leída", () => {
    expect(creatorMinimumStatus([tiktok({ raw: null, verified: true })]).status).toBe("ok");
  });

  it("los dos mínimos son inclusivos y hay que llegar a ambos", () => {
    expect(creatorMinimumStatus([tiktok({ followers: 10000, median_views_30d: 10000 })]).status).toBe("ok");
    const r = creatorMinimumStatus([tiktok({ followers: 9999, median_views_30d: 4000 })]);
    expect(r).toMatchObject({ status: "below", missingFollowers: 1, missingViews: 6000, followers: 9999, medianViews: 4000 });
    expect(creatorMinimumStatus([tiktok({ followers: 50000, median_views_30d: 9000 })]).missingFollowers).toBe(0);
  });

  it("usa el mínimo de Parámetros", () => {
    const min = { min_followers: 500, min_avg_views: 200 };
    expect(creatorMinimumStatus([tiktok({ followers: 600, median_views_30d: 300 })], min).status).toBe("ok");
  });

  it("explica cuánto tiene, cuánto le falta y qué hacer", () => {
    const r = creatorMinimumStatus([tiktok({ followers: 8000, median_views_30d: 12000 })]);
    const m = minimumMessage(r);
    expect(m.title).toMatch(/no llegas/i);
    expect(m.text).toContain("8.000 seguidores");
    expect(m.text).toContain("Te faltan 2.000 seguidores");
    expect(m.text).not.toContain("views más");
    // AD5 (06/12/2026): sin llegar al mínimo también se envía; lo revisa Ritmya a mano.
    expect(m.text).toMatch(/enviar tu perfil igualmente/);
    expect(minimumSubmitError(r)).toContain(m.title);
    expect(minimumMessage(creatorMinimumStatus([])).title).toMatch(/TikTok/);
    expect(minimumMessage(creatorMinimumStatus([tiktok({ raw: null, verified: false })])).title).toMatch(/Aún no/);
  });

  it("frases con separador de miles", () => {
    expect(minimumSentence(DEFAULT_CREATOR_MINIMUM)).toBe("10.000 seguidores y una mediana de 10.000 views por vídeo en TikTok");
    expect(minimumCheckLabel(creatorMinimumStatus([tiktok()]))).toContain("tiene 12.000 seguidores y 15.000 views de mediana");
  });

  it("valida el formulario de Parámetros", () => {
    expect(parseCreatorMinimum({ min_followers: 10000, min_avg_views: 0 })).toEqual({ ok: true, value: { min_followers: 10000, min_avg_views: 0 } });
    const bad = parseCreatorMinimum({ min_followers: null, min_avg_views: 1.5 });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(Object.keys(bad.errors).sort()).toEqual(["min_avg_views", "min_followers"]);
    expect(parseCreatorMinimum({ min_followers: -1, min_avg_views: 1 }).ok).toBe(false);
  });
});

describe("enviar el perfil (AD5)", () => {
  it("se envía llegando al mínimo o sin llegar (lo revisa el admin); sin TikTok o sin cifras, no", () => {
    expect(canSubmitProfile("ok")).toBe(true);
    expect(canSubmitProfile("below")).toBe(true);
    expect(canSubmitProfile("no_tiktok")).toBe(false);
    expect(canSubmitProfile("pending")).toBe(false);
  });
});
