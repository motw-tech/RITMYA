import { describe, expect, it } from "vitest";
import {
  canMessageEventAccepted,
  canRemoveAcceptedFromEvent,
  canApplyToEvent,
  canCancelEvent,
  canCloseEvent,
  canDecideEventApplication,
  canEditEvent,
  canPublishEvent,
  canWithdrawFromEvent,
  eventOpenForApplications,
  eventPhase,
  eventReadyProblem,
  eventRow,
  eventSchema,
  eventBriefProblem,
  eventContentText,
  isoToMadridLocal,
  madridLocalToIso,
  spotsLeft,
} from "./events";

const now = new Date("2026-11-05T12:00:00Z");
const published = { status: "published" as const, starts_at: "2026-11-20T20:00:00.000Z", apply_by: "2026-11-15T22:59:00.000Z", spots: 2, description: "Ven a la grabación del videoclip." };

describe("fechas de los eventos en hora de Madrid", () => {
  it("convierte la hora local de Madrid a UTC en invierno y en verano", () => {
    expect(madridLocalToIso("2026-11-20T21:30")).toBe("2026-11-20T20:30:00.000Z");
    expect(madridLocalToIso("2026-07-01T21:30")).toBe("2026-07-01T19:30:00.000Z");
  });
  it("rechaza fechas que no existen o mal escritas", () => {
    expect(madridLocalToIso("2026-02-30T10:00")).toBeNull();
    expect(madridLocalToIso("20/11/2026 21:30")).toBeNull();
    expect(madridLocalToIso("")).toBeNull();
  });
  it("vuelve a la hora local para el formulario", () => {
    expect(isoToMadridLocal("2026-11-20T20:30:00.000Z")).toBe("2026-11-20T21:30");
    expect(isoToMadridLocal("2026-07-01T19:30:00.000Z")).toBe("2026-07-01T21:30");
    expect(isoToMadridLocal(null)).toBe("");
  });
});

describe("formulario de evento", () => {
  const base = { title: "Grabación en Madrid", description: "Ven a la grabación del videoclip con el artista.", kind: "recording", city: "Madrid", venue: "Estudio", starts_at: "2026-11-20T21:30", apply_by: "2026-11-15T23:59", spots: "10", requirements: "", image_url: "" };
  it("acepta un evento correcto y lo pasa a columnas", () => {
    const p = eventSchema.safeParse(base);
    expect(p.success).toBe(true);
    if (!p.success) return;
    const row = eventRow(p.data);
    expect(row).toMatchObject({ spots: 10, starts_at: "2026-11-20T20:30:00.000Z", apply_by: "2026-11-15T22:59:00.000Z", requirements: null, image_url: null });
  });
  it("la fecha límite no puede ser posterior al evento", () => {
    const p = eventSchema.safeParse({ ...base, apply_by: "2026-11-21T10:00" });
    expect(p.success).toBe(false);
    expect(p.error?.issues[0]?.message).toMatch(/fecha límite/);
  });
  it("mismos límites que la base de datos", () => {
    expect(eventSchema.safeParse({ ...base, title: "x".repeat(121) }).success).toBe(false);
    expect(eventSchema.safeParse({ ...base, spots: "0" }).success).toBe(false);
    // B11: la imagen, solo https (sin protocolo se le pone https://).
    expect(eventSchema.safeParse({ ...base, image_url: "http://ejemplo.com/a.jpg" }).success).toBe(false);
    expect(eventSchema.safeParse({ ...base, image_url: "https://ejemplo.com/a.jpg" }).success).toBe(true);
    expect(eventSchema.safeParse({ ...base, image_url: "ejemplo.com/a.jpg" }).success).toBe(true);
    expect(eventSchema.safeParse({ ...base, spots: "1001" }).success).toBe(false);
    expect(eventSchema.safeParse({ ...base, kind: "fiesta" }).success).toBe(false);
  });
  it("completa el enlace de la imagen", () => {
    const p = eventSchema.safeParse({ ...base, image_url: "example.com/foto.jpg" });
    expect(p.success && p.data.image_url).toBe("https://example.com/foto.jpg");
  });
});

describe("reglas de estado", () => {
  it("solo se edita antes de publicarse", () => {
    expect(canEditEvent("draft")).toBeNull();
    expect(canEditEvent("pending_review")).toBeNull();
    expect(canEditEvent("published")).toMatch(/publicado/);
    expect(canEditEvent("cancelled")).toMatch(/cerrado/);
  });
  it("para enviarlo y publicarlo hacen falta descripción y fechas por venir", () => {
    expect(eventReadyProblem(published, now)).toBeNull();
    expect(eventReadyProblem({ ...published, description: "corta" }, now)).toMatch(/descripción/);
    expect(eventReadyProblem({ ...published, apply_by: "2026-11-01T00:00:00Z" }, now)).toMatch(/límite/);
    expect(canPublishEvent({ ...published, status: "pending_review" }, now)).toBeNull();
    expect(canPublishEvent(published, now)).toMatch(/no está en revisión/);
  });
  it("cancelar y cerrar", () => {
    expect(canCancelEvent(published, now)).toBeNull();
    expect(canCancelEvent({ ...published, starts_at: "2026-11-01T00:00:00Z" }, now)).toMatch(/celebrado/);
    expect(canCancelEvent({ ...published, status: "cancelled" }, now)).toMatch(/cerrado/);
    expect(canCloseEvent("published")).toBeNull();
    expect(canCloseEvent("draft")).not.toBeNull();
  });
  it("solicitudes: plazas, fecha límite y una por creador", () => {
    expect(eventOpenForApplications(published, 1, now)).toBeNull();
    expect(eventOpenForApplications(published, 2, now)).toMatch(/plazas/);
    expect(eventOpenForApplications({ ...published, apply_by: "2026-11-05T11:00:00Z" }, 0, now)).toMatch(/límite/);
    expect(eventOpenForApplications({ ...published, status: "draft" }, 0, now)).not.toBeNull();
    expect(canApplyToEvent(published, 0, "pending", now)).toMatch(/Ya te has apuntado/);
    expect(canApplyToEvent(published, 0, "rejected", now)).toMatch(/respondió/);
    expect(canApplyToEvent(published, 0, "withdrawn", now)).toBeNull();
    expect(spotsLeft(2, 3)).toBe(0);
  });
  it("aceptar exige plaza libre; rechazar no", () => {
    expect(canDecideEventApplication("pending", published, 1, true, now)).toBeNull();
    expect(canDecideEventApplication("pending", published, 2, true, now)).toMatch(/plazas/);
    expect(canDecideEventApplication("pending", published, 2, false, now)).toBeNull();
    expect(canDecideEventApplication("accepted", published, 0, false, now)).toMatch(/respondida/);
  });
  it("el creador cancela su solicitud antes del evento", () => {
    expect(canWithdrawFromEvent("accepted", published.starts_at, now)).toBeNull();
    expect(canWithdrawFromEvent("rejected", published.starts_at, now)).not.toBeNull();
    expect(canWithdrawFromEvent("pending", "2026-11-05T11:00:00Z", now)).toMatch(/empezado/);
    // B3: en un evento cancelado no se cancela la plaza (la organización recibía un aviso falso de plaza libre).
    expect(canWithdrawFromEvent("accepted", published.starts_at, now, "cancelled")).toMatch(/cancelado/);
    expect(canWithdrawFromEvent("accepted", published.starts_at, now, "closed")).toBeNull();
  });
  it("fase de un evento publicado", () => {
    expect(eventPhase(published, now).label).toBe("Publicado");
    expect(eventPhase(published, new Date("2026-11-16T00:00:00Z")).label).toBe("Inscripciones cerradas");
    expect(eventPhase(published, new Date("2026-11-21T00:00:00Z")).label).toBe("Celebrado");
  });
});

describe("aceptados: quitar y escribir (#428)", () => {
  const now = new Date("2026-11-10T10:00:00Z");
  const ev = { status: "published" as const, starts_at: "2026-11-20T18:00:00Z" };
  it("quitar: solo aceptados y antes de que empiece", () => {
    expect(canRemoveAcceptedFromEvent("accepted", ev, now)).toBeNull();
    expect(canRemoveAcceptedFromEvent("accepted", { ...ev, status: "closed" }, now)).toBeNull();
    expect(canRemoveAcceptedFromEvent("pending", ev, now)).not.toBeNull();
    expect(canRemoveAcceptedFromEvent("accepted", { ...ev, status: "cancelled" }, now)).not.toBeNull();
    expect(canRemoveAcceptedFromEvent("accepted", ev, new Date("2026-11-20T18:00:00Z"))).not.toBeNull();
  });
  it("escribir: con aceptados, publicado o cerrado, hasta un día después", () => {
    expect(canMessageEventAccepted(ev, 2, now)).toBeNull();
    expect(canMessageEventAccepted(ev, 0, now)).not.toBeNull();
    expect(canMessageEventAccepted({ ...ev, status: "pending_review" }, 2, now)).not.toBeNull();
    expect(canMessageEventAccepted(ev, 2, new Date("2026-11-21T10:00:00Z"))).toBeNull();
    expect(canMessageEventAccepted(ev, 2, new Date("2026-11-21T19:00:00Z"))).not.toBeNull();
  });
});

describe("eventos del audio de Joan (18/12/2026): tipo, contenido y presupuesto", () => {
  const base = { title: "Listening party", description: "Escucha del disco nuevo con creadores de Madrid.", kind: "listening_party", city: "Madrid", venue: "Sala", starts_at: "2026-11-20T21:30", apply_by: "2026-11-15T23:59", spots: "10", requirements: "", image_url: "" };
  it("guarda el contenido marcado y el presupuesto en céntimos", () => {
    const p = eventSchema.safeParse({ ...base, content_types: "reel,tiktok,reel", budget_eur: "1.500,50 €" });
    expect(p.success).toBe(true);
    if (!p.success) return;
    const row = eventRow(p.data);
    expect(row.kind).toBe("listening_party");
    expect(row.content_types).toEqual(["reel", "tiktok"]);
    expect(row.budget_cents).toBe(150050);
    expect(eventBriefProblem(row)).toBeNull();
  });
  it("sin contenido o sin presupuesto no se puede enviar", () => {
    const p = eventSchema.safeParse({ ...base, content_types: "", budget_eur: "" });
    expect(p.success).toBe(true);
    if (!p.success) return;
    const row = eventRow(p.data);
    expect(row.budget_cents).toBeNull();
    expect(eventBriefProblem(row)).toMatch(/contenido/);
    expect(eventBriefProblem({ ...row, content_types: ["story"] })).toMatch(/presupuesto/);
  });
  it("rechaza contenido desconocido y presupuestos no válidos", () => {
    expect(eventSchema.safeParse({ ...base, content_types: "podcast" }).success).toBe(false);
    expect(eventSchema.safeParse({ ...base, budget_eur: "abc" }).success).toBe(false);
    expect(eventSchema.safeParse({ ...base, budget_eur: "0,50" }).success).toBe(false);
  });
  it("texto del contenido", () => {
    expect(eventContentText(["reel", "story", "tiktok"])).toBe("Reel, Historia y TikTok");
    expect(eventContentText(["tiktok"])).toBe("TikTok");
    expect(eventContentText([])).toBe("");
  });
});
