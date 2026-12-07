import { describe, expect, it } from "vitest";
import {
  budgetThresholdCrossed,
  extendedDeadlineIso,
  fitPhrase,
  upcomingPrizeReserveCents,
  campaignEditMode,
  canAcceptProposal,
  canApproveCampaign,
  canApproveVideo,
  canCancelCampaign,
  canCounterProposal,
  canExtendBudget,
  canPause,
  canRejectProposal,
  canRejectVideo,
  canRemoveCreator,
  canRequestChanges,
  canResume,
  canReverseApproval,
  counterOfferProblem,
  isOverdue,
  overdueExit,
  isSafeFilePath,
  memberCan,
  videosThatFit,
} from "@/lib/campaign-rules";
import { campaignContentSchema, campaignDiff, normalizeUrl } from "@/lib/campaign-form";
import { eurCell, toCsv } from "@/lib/csv";
import { formatDateEs, formatDateTimeEs } from "@/lib/dates";

describe("campañas", () => {
  it("#46 solo se aprueba desde «Esperando aprobación»", () => {
    expect(canApproveCampaign("pending_approval")).toBeNull();
    expect(canApproveCampaign("paused")).not.toBeNull();
    expect(canApproveCampaign("pending_review")).not.toBeNull();
  });
  it("#144 edición directa antes de publicarse, propuesta de cambios después, nada si está cerrada", () => {
    expect(campaignEditMode("pending_review")).toBe("direct");
    expect(campaignEditMode("pending_approval")).toBe("direct");
    expect(campaignEditMode("active")).toBe("request");
    expect(campaignEditMode("paused")).toBe("request");
    expect(campaignEditMode("cancelled")).toBeNull();
    expect(campaignEditMode("draft")).toBeNull();
  });
  it("#145 pausa y reanudación: la organización solo reanuda sus pausas", () => {
    expect(canPause("active")).toBeNull();
    expect(canPause("pending_approval")).not.toBeNull();
    expect(canResume("paused", "org")).toBeNull();
    expect(canResume("paused", "admin")).toMatch(/Ritmya/);
    expect(canResume("paused", "admin", "admin")).toBeNull();
    expect(canResume("active", "org")).not.toBeNull();
  });
  it("#47 no se cancela con vídeos en revisión ni dos veces", () => {
    expect(canCancelCampaign("active", 0)).toBeNull();
    expect(canCancelCampaign("active", 2)).toMatch(/2 vídeos en revisión/);
    expect(canCancelCampaign("cancelled", 0)).not.toBeNull();
  });
  it("#48 se amplía la bolsa de campañas publicadas con bolsa", () => {
    expect(canExtendBudget("active", 1000)).toBeNull();
    expect(canExtendBudget("active", null)).not.toBeNull();
    expect(canExtendBudget("pending_review", 1000)).not.toBeNull();
    expect(canExtendBudget("finished", 1000)).not.toBeNull();
  });
});

describe("propuestas", () => {
  it("#44 la organización no acepta su propia contraoferta", () => {
    expect(canAcceptProposal("countered", "active")).toMatch(/solo él puede aceptarla/);
    expect(canAcceptProposal("requested", "active")).toBeNull();
  });
  it("#137 no se acepta ni contraoferta en campañas no abiertas", () => {
    for (const st of ["paused", "cancelled", "finished", "pending_approval", "pending_review"] as const) {
      expect(canAcceptProposal("requested", st)).not.toBeNull();
      expect(canCounterProposal("requested", st)).not.toBeNull();
    }
    expect(canCounterProposal("countered", "approved")).toBeNull();
  });
  it("#45 rechazar solo propuestas abiertas; la baja solo a creadores dentro", () => {
    expect(canRejectProposal("requested")).toBeNull();
    expect(canRejectProposal("countered")).toBeNull();
    for (const st of ["accepted", "withdrawn", "removed", "rejected"] as const) expect(canRejectProposal(st)).not.toBeNull();
    expect(canRemoveCreator("accepted")).toBeNull();
    expect(canRemoveCreator("requested")).not.toBeNull();
  });
  it("#151 contraoferta: con céntimos, distinta de lo pedido y dentro de la bolsa libre", () => {
    expect(counterOfferProblem(15000, 20000, 100000)).toBeNull();
    expect(counterOfferProblem(20000, 20000, 100000)).toMatch(/lo mismo/);
    // Sin suelo en el mínimo del creador (22/11/2026): desde 1 €.
    expect(counterOfferProblem(100, 6000, 100000)).toBeNull();
    expect(counterOfferProblem(0, 6000, 100000)).toMatch(/mínimo 1 €/);
    // Con céntimos (auditoría post-Joan): 12,50 € vale, como anuncia el formulario.
    expect(counterOfferProblem(1250, 20000, null)).toBeNull();
    expect(counterOfferProblem(1250.5, 20000, null)).toMatch(/mínimo 1 €/);
    expect(counterOfferProblem(30000, 20000, 10000)).toMatch(/no cabría/);
    expect(counterOfferProblem(50, 20000, null)).not.toBeNull();
    expect(videosThatFit(100000, 15000)).toBe(6);
    expect(videosThatFit(null, 15000)).toBeNull();
    expect(videosThatFit(-500, 15000)).toBe(0);
  });
});

describe("vídeos", () => {
  it("#43 aprobar: solo pendientes, campaña en marcha (o terminada) y creador aceptado", () => {
    expect(canApproveVideo("submitted", "active", "accepted")).toBeNull();
    expect(canApproveVideo("changes_requested", "finished", "accepted")).toBeNull();
    expect(canApproveVideo("rejected", "active", "accepted")).not.toBeNull();
    expect(canApproveVideo("submitted", "cancelled", "accepted")).not.toBeNull();
    expect(canApproveVideo("submitted", "paused", "accepted")).toMatch(/pausada/);
    expect(canApproveVideo("submitted", "active", "removed")).not.toBeNull();
    expect(canApproveVideo("submitted", "active", "withdrawn")).not.toBeNull();
  });
  it("pedir cambios solo sobre enviados; rechazar también con cambios pedidos", () => {
    expect(canRequestChanges("submitted")).toBeNull();
    expect(canRequestChanges("changes_requested")).not.toBeNull();
    expect(canRejectVideo("changes_requested")).toBeNull();
    expect(canRejectVideo("approved")).not.toBeNull();
  });
  it("#142 la anulación de la organización caduca a las 48 h", () => {
    const now = new Date("2026-11-04T12:00:00Z");
    expect(canReverseApproval("approved", "2026-11-03T13:00:00Z", now)).toBeNull();
    expect(canReverseApproval("approved", "2026-11-01T12:00:00Z", now)).toMatch(/48 h/);
    expect(canReverseApproval("submitted", "2026-11-04T11:00:00Z", now)).not.toBeNull();
  });
  it("#296 con el enlace ya pegado la organización no puede anular", () => {
    const now = new Date("2026-11-04T12:00:00Z");
    expect(canReverseApproval("approved", "2026-11-04T11:00:00Z", now, { publication_status: "pending" })).toBeNull();
    expect(canReverseApproval("approved", "2026-11-04T11:00:00Z", now, { publication_status: "submitted" })).toMatch(/publicado/);
    expect(canReverseApproval("approved", "2026-11-04T11:00:00Z", now, { publication_status: "failed", published_url: "https://www.tiktok.com/@x/video/1" })).toMatch(/publicado/);
  });
  it("#152 fuera de plazo no cuenta vídeos rechazados", () => {
    const now = new Date("2026-11-10T00:00:00Z");
    const app = { status: "accepted", deadline_at: "2026-11-05T00:00:00Z" };
    expect(isOverdue(app, [], now)).toBe(true);
    expect(isOverdue(app, [{ status: "rejected" }], now)).toBe(true);
    expect(isOverdue(app, [{ status: "submitted" }], now)).toBe(false);
    expect(isOverdue({ ...app, deadline_at: "2026-11-20T00:00:00Z" }, [], now)).toBe(false);
    expect(isOverdue(app, [], now, "finished")).toBe(false);
    expect(isOverdue(app, [], now, "active")).toBe(true);
    expect(isOverdue(app, [], now, "paused")).toBe(false);
  });
  it("#143 avisos de bolsa al cruzar el 80 % y el 100 %", () => {
    expect(budgetThresholdCrossed(1000, 700, 850)).toBe(80);
    expect(budgetThresholdCrossed(1000, 850, 1000)).toBe(100);
    expect(budgetThresholdCrossed(1000, 850, 900)).toBeNull();
    expect(budgetThresholdCrossed(null, 0, 900)).toBeNull();
  });
  it("#131 solo se firman rutas dentro de su carpeta", () => {
    const c = "11111111-1111-1111-1111-111111111111";
    expect(isSafeFilePath(`${c}/videos/a.mp4`, `${c}/videos/`)).toBe(true);
    expect(isSafeFilePath(`22222222-2222-2222-2222-222222222222/facturas/f.pdf`, `${c}/videos/`)).toBe(false);
    expect(isSafeFilePath(`${c}/videos/../facturas/f.pdf`, `${c}/videos/`)).toBe(false);
    expect(isSafeFilePath(`${c}/videos//x`, `${c}/videos/`)).toBe(false);
    expect(isSafeFilePath(`${c}/videos/`, `${c}/videos/`)).toBe(false);
  });
});

describe("roles del equipo (#148)", () => {
  it("el responsable gestiona equipo, datos y dinero; el miembro, las campañas", () => {
    expect(memberCan("owner", "team")).toBe(true);
    expect(memberCan("owner", "money")).toBe(true);
    expect(memberCan("member", "team")).toBe(false);
    expect(memberCan("member", "org_data")).toBe(false);
    expect(memberCan("member", "money")).toBe(false);
    expect(memberCan("member", "campaigns")).toBe(true);
  });

  it("S3-4 aprobar vídeos: el responsable siempre; el miembro solo con el permiso", () => {
    expect(memberCan("owner", "videos")).toBe(true);
    expect(memberCan({ role: "owner", can_review_videos: false }, "videos")).toBe(true);
    expect(memberCan("member", "videos")).toBe(false);
    expect(memberCan({ role: "member", can_review_videos: false }, "videos")).toBe(false);
    expect(memberCan({ role: "member", can_review_videos: null }, "videos")).toBe(false);
    expect(memberCan({ role: "member", can_review_videos: true }, "videos")).toBe(true);
    // El permiso de vídeos no da nada más.
    expect(memberCan({ role: "member", can_review_videos: true }, "money")).toBe(false);
    expect(memberCan({ role: "member", can_review_videos: true }, "team")).toBe(false);
    expect(memberCan({ role: "member", can_review_videos: false }, "campaigns")).toBe(true);
  });
});

describe("formulario de campaña", () => {
  it("#254 normaliza enlaces sin https:// y da errores con el campo", () => {
    expect(normalizeUrl("drive.google.com/x")).toBe("https://drive.google.com/x");
    expect(normalizeUrl(" ")).toBe("");
    const ok = campaignContentSchema.safeParse({ name: "Lanzamiento", material_url: "drive.google.com/x", budget_eur: "1500" });
    expect(ok.success && ok.data.material_url).toBe("https://drive.google.com/x");
    const bad = campaignContentSchema.safeParse({ name: "X" });
    expect(bad.success).toBe(false);
    const long = campaignContentSchema.safeParse({ name: "Ok", brief: "a".repeat(6000) });
    expect(long.success ? "" : long.error.issues[0].message).toMatch(/^Brief: máximo/);
    const dates = campaignContentSchema.safeParse({ name: "Ok", start_date: "2026-12-10", end_date: "2026-12-01" });
    expect(dates.success).toBe(false);
  });
  it("bolsa y máximos: vacío = sin límite; 0 no se acepta", () => {
    const empty = campaignContentSchema.safeParse({ name: "Ok", budget_eur: "", max_creators: "", max_videos_per_creator: "" });
    expect(empty.success && [empty.data.budget_eur, empty.data.max_creators, empty.data.max_videos_per_creator]).toEqual([undefined, undefined, undefined]);
    const one = campaignContentSchema.safeParse({ name: "Ok", budget_eur: "1", max_creators: "1", max_videos_per_creator: "1" });
    expect(one.success).toBe(true);
    for (const [field, msg] of [["budget_eur", /^Presupuesto: mínimo 1 €/], ["max_creators", /^Máx\. creadores: mínimo 1/], ["max_videos_per_creator", /^Máx\. vídeos por creador: mínimo 1/]] as const) {
      const zero = campaignContentSchema.safeParse({ name: "Ok", [field]: "0" });
      expect(zero.success ? "" : zero.error.issues[0].message).toMatch(msg);
    }
  });
  it("diferencias solo en los campos pedidos", () => {
    expect(campaignDiff({ brief: "a", name: "x" }, { brief: "b", name: "x" }, ["brief", "name"] as const)).toEqual({ brief: { from: "a", to: "b" } });
    expect(campaignDiff({ brief: null }, { brief: "" }, ["brief"] as const)).toEqual({});
  });
});

describe("CSV y fechas", () => {
  it("#247 CSV con ; BOM, comillas y sin fórmulas", () => {
    const csv = toCsv(["a", "b"], [["x;y", "=SUM(1)"], [eurCell(-1250), null]]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('"x;y";\'=SUM(1)');
    expect(csv).toContain("-12,5;");
  });
  it("#242 horas en hora de Madrid", () => {
    expect(formatDateTimeEs("2026-11-04T17:00:00Z")).toContain("18:00");
    expect(formatDateTimeEs("2026-07-04T16:00:00Z")).toContain("18:00");
    expect(formatDateEs("2026-11-04")).toBe("04/11/2026");
  });
});

describe("upcomingPrizeReserveCents (#424)", () => {
  it("antes de publicar, toda la bolsa de premios prevista", () => {
    expect(upcomingPrizeReserveCents("pending_review", { prize_pool_cents: 6000, prize_reserved_cents: 0 })).toBe(6000);
    expect(upcomingPrizeReserveCents("draft", { prize_pool_cents: 6000 })).toBe(6000);
  });
  it("publicada o cerrada, nada (ya la reserva la base de datos o ya se repartió)", () => {
    expect(upcomingPrizeReserveCents("active", { prize_pool_cents: 6000, prize_reserved_cents: 6000 })).toBe(0);
    expect(upcomingPrizeReserveCents("finished", { prize_pool_cents: 6000, prize_reserved_cents: 0 })).toBe(0);
    expect(upcomingPrizeReserveCents("cancelled", { prize_pool_cents: 6000 })).toBe(0);
  });
  it("sin bolsa de premios, nada", () => {
    expect(upcomingPrizeReserveCents("pending_review", { prize_pool_cents: null })).toBe(0);
  });
});

describe("fitPhrase (#437)", () => {
  it("sin máximo por creador, lo que cabe con lo libre", () => {
    expect(fitPhrase(13, null, 9000)).toBe("con lo libre caben 13 vídeos");
  });
  it("con máximo, el creador no sube más que el máximo", () => {
    expect(fitPhrase(13, 3, 9000).replace(/\s/g, " ")).toBe("puede subir hasta 3 vídeos (270 €) y caben con lo libre");
    expect(fitPhrase(2, 3, 9000)).toBe("puede subir hasta 3 vídeos, pero con lo libre solo caben 2");
    expect(fitPhrase(0, 1, 6000)).toBe("puede subir hasta 1 vídeo, pero ahora no cabe ninguno con lo libre");
  });
  it("sin dato de lo libre, nada", () => {
    expect(fitPhrase(null, 3, 9000)).toBe("");
  });
});

describe("extendedDeadlineIso", () => {
  const now = new Date("2026-11-24T10:00:00Z");
  it("da 24 h desde ahora", () => {
    expect(extendedDeadlineIso(now, null)).toBe("2026-11-25T10:00:00.000Z");
    expect(extendedDeadlineIso(now, "2026-12-20T22:59:59.999Z")).toBe("2026-11-25T10:00:00.000Z");
  });
  it("no pasa del fin de la campaña", () => {
    expect(extendedDeadlineIso(now, "2026-11-24T22:59:59.999Z")).toBe("2026-11-24T22:59:59.999Z");
  });
  it("null si la campaña ya terminó o queda menos de una hora", () => {
    expect(extendedDeadlineIso(now, "2026-11-24T09:00:00Z")).toBeNull();
    expect(extendedDeadlineIso(now, "2026-11-24T10:30:00Z")).toBeNull();
  });
});

describe("plazos automáticos (auditoría 05/12/2026)", () => {
  const deadline = "2026-12-10T10:00:00.000Z";
  it("sin tiempo extra: puede dárselo durante la ventana y sale al acabar", () => {
    expect(overdueExit({ deadline_at: deadline, deadline_extended_at: null }, 24, new Date("2026-12-10T20:00:00.000Z"))).toEqual({ canExtend: true, exitAt: "2026-12-11T10:00:00.000Z" });
    expect(overdueExit({ deadline_at: deadline, deadline_extended_at: null }, 24, new Date("2026-12-11T10:00:00.000Z")).canExtend).toBe(false);
  });
  it("con el tiempo extra ya dado: no se puede dar otra vez y sale al vencer (sin otra ventana)", () => {
    expect(overdueExit({ deadline_at: deadline, deadline_extended_at: "2026-12-10T12:00:00.000Z" }, 24)).toEqual({ canExtend: false, exitAt: deadline });
  });
  it("sin plazo, nada", () => {
    expect(overdueExit({ deadline_at: null }, 24)).toEqual({ canExtend: false, exitAt: null });
  });
  it("el tiempo extra usa las horas de Parámetros, con tope en el fin de la campaña", () => {
    const now = new Date("2026-12-10T10:00:00.000Z");
    expect(extendedDeadlineIso(now, null, 48)).toBe("2026-12-12T10:00:00.000Z");
    expect(extendedDeadlineIso(now, "2026-12-11T00:00:00.000Z", 48)).toBe("2026-12-11T00:00:00.000Z");
  });
});
