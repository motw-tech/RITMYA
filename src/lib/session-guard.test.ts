import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { canPromoteFromAdminEmails, isReservedAdminEmail, isWriteRequest, parseAdminEmails } from "./session-guard";
import { accountIdWith, maskEmail, readAccountHintWith, signAccountHintWith } from "./account-hint";

describe("modo «ver como»: ¿la petición escribe?", () => {
  it("acción con JavaScript (cabecera next-action)", () => {
    expect(isWriteRequest({ nextAction: "abc123", contentType: "text/plain;charset=UTF-8" })).toBe(true);
    expect(isWriteRequest({ nextAction: "" })).toBe(true);
  });
  it("formulario sin JavaScript (multipart con $ACTION_ID_, sin next-action)", () => {
    expect(isWriteRequest({ contentType: "multipart/form-data; boundary=----x" })).toBe(true);
    expect(isWriteRequest({ contentType: "application/x-www-form-urlencoded" })).toBe(true);
  });
  it("cualquier otro cuerpo o método distinto de GET/HEAD", () => {
    expect(isWriteRequest({ contentType: "application/json" })).toBe(true);
    expect(isWriteRequest({ method: "POST" })).toBe(true);
    expect(isWriteRequest({ method: "put" })).toBe(true);
  });
  it("las páginas pedidas con GET (navegación, RSC, precarga) pasan", () => {
    expect(isWriteRequest({})).toBe(false);
    expect(isWriteRequest({ nextAction: null, contentType: null })).toBe(false);
    expect(isWriteRequest({ contentType: "  " })).toBe(false);
    expect(isWriteRequest({ method: "GET" })).toBe(false);
    expect(isWriteRequest({ method: "HEAD" })).toBe(false);
  });
});

describe("ADMIN_EMAILS", () => {
  const list = parseAdminEmails(" Admin@Viralizamos.es, ,otro@x.com ");
  it("normaliza la lista", () => {
    expect(list).toEqual(["admin@viralizamos.es", "otro@x.com"]);
    expect(parseAdminEmails(undefined)).toEqual([]);
  });
  it("emails reservados sin distinguir mayúsculas", () => {
    expect(isReservedAdminEmail("ADMIN@viralizamos.es ", list)).toBe(true);
    expect(isReservedAdminEmail("nadie@viralizamos.es", list)).toBe(false);
    expect(isReservedAdminEmail(null, list)).toBe(false);
  });

  const base = { email: "admin@viralizamos.es", email_confirmed_at: "2026-11-01T00:00:00Z", app_metadata: { provider: "email" } };
  it("asciende al que se registró y confirmó él mismo", () => {
    expect(canPromoteFromAdminEmails(base, list)).toBe(true);
  });
  it("no asciende sin confirmar, fuera de la lista ni revocado", () => {
    expect(canPromoteFromAdminEmails({ ...base, email_confirmed_at: null }, list)).toBe(false);
    expect(canPromoteFromAdminEmails({ ...base, email: "x@y.com" }, list)).toBe(false);
    expect(canPromoteFromAdminEmails({ ...base, app_metadata: { admin_revoked: true } }, list)).toBe(false);
  });
  it("no asciende cuentas creadas o invitadas desde el panel, ni con el email puesto por un admin", () => {
    expect(canPromoteFromAdminEmails({ ...base, app_metadata: { role: "artist", created_by: "panel" } }, list)).toBe(false);
    expect(canPromoteFromAdminEmails({ ...base, invited_at: "2026-11-01T00:00:00Z" }, list)).toBe(false);
    expect(canPromoteFromAdminEmails({ ...base, app_metadata: { email_set_by_admin: true } }, list)).toBe(false);
  });
});

describe("cuenta firmada en /auth/confirmar", () => {
  const secret = "s3cret";
  const token = "a".repeat(56);
  it("enmascara el email", () => {
    expect(maskEmail("marco@majotek.com")).toBe("m***@majotek.com");
    expect(maskEmail("sinarroba")).toBe("");
  });
  it("se enseña solo con la firma válida de este token", () => {
    const h = signAccountHintWith(secret, token, "Marco@Majotek.com");
    expect(h.cuenta).toBe("M***@Majotek.com");
    const r = readAccountHintWith(secret, token, h.cuenta, h.cf);
    expect(r?.masked).toBe("M***@Majotek.com");
    expect(r?.id).toBe(accountIdWith(secret, "marco@majotek.com"));
  });
  it("no se enseña un `cuenta` fabricado, sin firma, con otro token o con otro secreto", () => {
    const h = signAccountHintWith(secret, token, "marco@majotek.com");
    expect(readAccountHintWith(secret, token, "v***@victima.com", h.cf)).toBeNull();
    expect(readAccountHintWith(secret, token, h.cuenta, undefined)).toBeNull();
    expect(readAccountHintWith(secret, "b".repeat(56), h.cuenta, h.cf)).toBeNull();
    expect(readAccountHintWith("otro", token, h.cuenta, h.cf)).toBeNull();
    expect(readAccountHintWith(secret, token, h.cuenta, "x.y")).toBeNull();
  });
  it("el id distingue la cuenta abierta en el navegador", () => {
    expect(accountIdWith(secret, "a@x.com")).not.toBe(accountIdWith(secret, "b@x.com"));
    expect(accountIdWith(secret, " A@X.com")).toBe(accountIdWith(secret, "a@x.com"));
  });
});
