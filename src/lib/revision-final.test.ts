import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { autoApproveSkipped, autoApproveWarns, counterExpired, counterWarnText } from "@/lib/campaign-flow-limits";
import { fromOrgPriceExact, orgBalanceShown, toOrgGross, toOrgPrice } from "@/lib/economics";
import { sendToReviewProblem } from "@/lib/campaign-publish-rules";
import { reportInvestmentShownByVideo, type ReportVideo } from "@/lib/campaign-report";
import { prizeCloseText, ratioText } from "@/lib/prizes";
import { parseCampaignFlow } from "@/lib/campaign-settings";

/**
 * Revisión final (auditoría de código y comparación con el PDF y el audio de Joan): artista, admin y dinero.
 * Las funciones puras se prueban con números; lo que vive en páginas y acciones, leyendo el código.
 */
const read = (p: string) => readFileSync(join(process.cwd(), "src", p), "utf8");
const body = (src: string, name: string) => {
  const i = src.search(new RegExp(`(export )?(async )?function ${name}\\(`));
  expect(i, `no encuentro ${name}`).toBeGreaterThanOrEqual(0);
  const rest = src.slice(i + 1);
  const j = rest.search(/\n(export )?(async )?function /);
  return j < 0 ? rest : rest.slice(0, j);
};

describe("contraofertas (A3a, A3b/AD1, A14b, L-D2)", () => {
  it("aviso antes de caducar: las horas de Parámetros, de 0 a 23 (0 = sin aviso)", () => {
    expect(parseCampaignFlow({}).counter_warn_hours).toBe(1);
    expect(parseCampaignFlow({ counter_warn_hours: 3 }).counter_warn_hours).toBe(3);
    expect(parseCampaignFlow({ counter_warn_hours: 99 }).counter_warn_hours).toBe(23);
    expect(parseCampaignFlow({ counter_warn_hours: -4 }).counter_warn_hours).toBe(0);
    expect(counterWarnText(1)).toBe("; le avisamos cuando le quede 1 h");
    expect(counterWarnText(3)).toBe("; le avisamos cuando le queden 3 h");
    expect(counterWarnText(0)).toBe("");
  });

  it("la tarea de aviso usa counter_warn_hours, no 1 h fija", () => {
    const src = read("lib/cron/jobs.ts");
    expect(src).toMatch(/warnExpiringCounters\(\{ deadline, hours: \(await getCampaignFlow\(\)\)\.counter_warn_hours \}\)/);
    expect(read("lib/cron/counter-warnings.ts")).not.toMatch(/counters_expiring", \{ p_hours: 1 \}/);
  });

  it("contraoferta con céntimos: 61,02 € al 20 % se guarda con el neto cuyo bruto es 61,02 € (antes salía 61,03 €)", () => {
    const net = fromOrgPriceExact(6102, 20);
    expect(Math.abs(toOrgPrice(net, 20) - 6102)).toBeLessThanOrEqual(1);
    expect(toOrgPrice(fromOrgPriceExact(1250, 20), 20)).toBe(1250);
    expect(fromOrgPriceExact(1250, 20)).toBe(1000);
    // Todo importe en bruto que tiene un neto exacto vuelve a sí mismo.
    for (let n = 100; n < 400; n++) expect(toOrgPrice(fromOrgPriceExact(toOrgPrice(n, 20), 20), 20)).toBe(toOrgPrice(n, 20));
  });

  it("A3a: las que caducaron sin responder a la contraoferta no se listan en Propuestas; una baja voluntaria sí", () => {
    expect(counterExpired({ status: "withdrawn", counter_note: "No respondió a la contraoferta en 24 h." })).toBe(true);
    expect(counterExpired({ status: "withdrawn", counter_note: "Me ha surgido otra cosa" })).toBe(false);
    expect(counterExpired({ status: "rejected", counter_note: "No respondió a la contraoferta en 24 h." })).toBe(false);
    expect(read("app/app/artista/campanas/[id]/page.tsx")).toMatch(/closedApps = all\.filter\([^\n]*!counterExpired\(a\)\)/);
  });

  it("A14c/L-D2: los límites de la contraoferta viajan en céntimos (26,25 € no se corta a 26 €)", () => {
    const page = read("app/app/artista/campanas/[id]/page.tsx");
    expect(page).toMatch(/<ProposalDecision[^>]*minCents=/);
    expect(page).toMatch(/<ProposalDecision[^>]*maxCents=/);
    expect(page).not.toMatch(/minOrgCounterEur/);
  });
});

describe("aprobación automática (L-P3, M8)", () => {
  it("se salta en silencio los vídeos que no tocan y solo avisa de lo que el artista puede resolver", () => {
    for (const h of ["already_approved", "not_reviewable", "campaign_paused", "campaign_closed", "auto_skip", "ritmya_reviews"]) {
      expect(autoApproveSkipped(h)).toBe(true);
      expect(autoApproveWarns(h)).toBe(false);
    }
    for (const h of ["budget_exceeded", "insufficient_balance", "max_videos"]) {
      expect(autoApproveSkipped(h)).toBe(false);
      expect(autoApproveWarns(h)).toBe(true);
    }
    expect(autoApproveSkipped(null)).toBe(false);
    expect(autoApproveWarns(undefined)).toBe(false);
  });

  it("M8: el plazo de revisión que ve el artista sale de review_hours y de review_from", () => {
    const page = read("app/app/artista/campanas/[id]/page.tsx");
    expect(page).toMatch(/reviewHoursText\(v\.review_from \?\? v\.created_at, flow\.review_hours\)/);
    expect(body(page, "reviewHoursText")).toMatch(/reviewHours > 0/);
  });
});

describe("presupuesto (A4b, A10c, L-D1, L-D5, L-C4, M10, A13)", () => {
  it("A4b: enviar a revisión exige el presupuesto, mínimo en bruto; no exige fecha de fin", () => {
    expect(sendToReviewProblem({ budgetNetCents: null }, 20, 500)?.field).toBe("budget_eur");
    expect(sendToReviewProblem({ budgetNetCents: 39_000 }, 20, 500)?.error).toMatch(/mínimo/);
    expect(sendToReviewProblem({ budgetNetCents: 40_000 }, 20, 500)).toBeNull(); // 400 € netos = 500 € en bruto
    expect(sendToReviewProblem({ budgetNetCents: 39_999 }, 20, 500)).toBeNull(); // céntimo de redondeo
  });

  it("L-C4: sin poder leer la facturación, crear la campaña falla (no se trata como «sin bloqueo»)", () => {
    const src = body(read("app/app/artista/actions.ts"), "createCampaignOrg");
    expect(src).toMatch(/orgBillingStatus\([^)]*\)\.catch\(\(\) => null\)/);
    expect(src).toMatch(/if \(!billing\) return \{ error: BILLING_UNREADABLE \}/);
  });

  it("M10/A13: la propuesta de macroinfluencers comprueba la facturación y resuelve el enlace corto del sound", () => {
    const src = read("app/app/artista/macroinfluencers/actions.ts");
    expect(src).toMatch(/billingPublishProblem\(org\.id, "org"\)/);
    expect(src).toMatch(/resolveSoundUrl\(/);
    expect(src).toMatch(/SOUND_NOT_RESOLVED/);
  });

  it("L-D1: bajar el presupuesto no enseña cifras netas al artista", () => {
    const src = body(read("lib/campaign-flow.ts"), "reduceCampaignBudget");
    const lines = src.split("\n").filter((l) => /hint === "(pending_exists|below_used)"/.test(l));
    expect(lines.length).toBe(2);
    for (const l of lines) expect(l).not.toMatch(/formatMoney|\$\{/);
  });

  it("A10c: bajar o mover va dentro de «Ampliar presupuesto», no en un control aparte", () => {
    const page = read("app/app/artista/campanas/[id]/page.tsx");
    expect(page).not.toMatch(/<ReduceBudget\b/);
    expect(page).toMatch(/<AppExtendBudget[^\n]*reduce=\{reduceOption\}/);
    expect(page).toMatch(/<ExtendBudget[^\n]*reduce=\{reduceOption\}/);
    const decide = read("app/app/artista/campanas/[id]/Decide.tsx");
    expect(decide).toMatch(/Bajar o mover/);
    expect(decide).not.toMatch(/export function ReduceBudget\(/);
  });
});

describe("cifras del artista (M4, A14d, A14e, AD10, L-D6)", () => {
  it("AD10: el saldo no cambia si se baja el % de la organización sin ningún movimiento", () => {
    const txs = [
      { id: "d", kind: "deposit", amount_cents: 100_000, campaign_id: null },
      { id: "f", kind: "fee", amount_cents: -20_000, campaign_id: null },
      { id: "c", kind: "charge", amount_cents: -8_000, campaign_id: "c1" },
    ];
    const at20 = orgBalanceShown(txs, () => 20, 20);
    const at15 = orgBalanceShown(txs, () => 20, 15);
    expect(at20.balance).toBe(100_000 - 10_000);
    expect(at15.balance).toBe(at20.balance);
    expect(at20.paidInPct).toBe(20);
  });

  it("A14d: la inversión del informe suma el bruto de cada vídeo, como el saldo", () => {
    const v = (price: number) => ({ status: "approved", earning_id: "e", price_cents: price, bonus_status: null, bonus_reserved_cents: null }) as unknown as ReportVideo;
    const r = reportInvestmentShownByVideo([v(333), v(333), v(334)], 0, 20);
    expect(r.videos).toBe(toOrgGross(333, 20) * 2 + toOrgGross(334, 20));
    expect(r.total).toBe(r.videos);
  });

  it("M4: el tablero de premios enseña al artista el bruto y lo que va a los creadores", () => {
    const src = read("components/app/PrizeBoard.tsx");
    expect(src).toMatch(/const m = \(cents: number\): number => \(audience === "org" \? toOrgGross\(cents, servicePct\) : cents\)/);
    expect(src).toMatch(/para los creadores/);
    expect(read("app/app/artista/campanas/[id]/page.tsx")).toMatch(/<PrizeBoard[^>]*servicePct=\{pct\}/);
  });

  it("A14e: Parámetros explica el precio del artista como ÷ (1 − %), sin ×(1+%)", () => {
    const src = read("app/app/admin/(plataforma)/parametros/ParamsForms.tsx");
    expect(src).toMatch(/toOrgPrice\(/);
    expect(src).not.toMatch(/1 \+ (p\.)?artist_pct/);
  });

  it("A6b/A6c: multiplicador con 2 decimales y una sola medida, a los N días del cierre", () => {
    expect(ratioText(27_500 / 16_660)).toBe("1,65×");
    expect(ratioText(1.1)).toBe("1,10×");
    expect(prizeCloseText(3)).toBe("a los 3 días del cierre");
    expect(prizeCloseText(1)).toBe("a 1 día del cierre");
  });
});

describe("pantallas (A5, AD5, L-UI3, L-UI4, H1)", () => {
  it("A5: Vídeos es una sola lista y la app usa los mismos nombres de pestaña que la web", () => {
    const page = read("app/app/artista/campanas/[id]/page.tsx");
    expect(page).not.toMatch(/videoSections/);
    expect(page).not.toMatch(/APP_TAB_LABEL/);
    expect(page).toMatch(/videoList\.map\(/);
  });

  it("AD5: el admin ve cuándo se envió un creador por debajo del mínimo", () => {
    expect(read("app/app/admin/(plataforma)/creadores/page.tsx")).toMatch(/below_minimum_at/);
    const detail = read("app/app/admin/(plataforma)/creadores/[id]/page.tsx");
    expect(detail).toMatch(/select\("[^"]*below_minimum_at/);
    expect(detail).toMatch(/priv\?\.below_minimum_at &&/);
  });

  it("L-UI3: la página de nueva campaña no lee si es la app (no lo usa)", () => {
    expect(read("app/app/artista/campanas/nueva/page.tsx")).not.toMatch(/isAppRequest/);
  });

  it("L-UI4: «Hasta un N %» de referidos sale de Parámetros", () => {
    const menu = read("app/app/artista/cuenta/AppAccountMenu.tsx");
    expect(menu).not.toMatch(/Hasta un 10 %/);
    expect(read("app/app/artista/cuenta/page.tsx")).toMatch(/referral_artist_pct_1/);
  });
});
