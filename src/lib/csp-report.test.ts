import { describe, expect, it } from "vitest";
import { parseCspReports } from "@/lib/csp-report";
import { needsSession, skipsSession } from "@/proxy";

describe("informes de CSP (#336)", () => {
  it("formato report-uri: sin query ni dominio de la página", () => {
    const r = parseCspReports({ "csp-report": { "violated-directive": "script-src-elem 'self'", "blocked-uri": "https://cdn.example/x.js?token=1", "document-uri": "https://viralizamos.es/app/creador?code=abc" } });
    expect(r).toEqual([{ directive: "script-src-elem", blocked: "https://cdn.example/x.js", path: "/app/creador", sample: null }]);
  });
  it("formato report-to: solo las violaciones de CSP", () => {
    const r = parseCspReports([
      { type: "csp-violation", body: { effectiveDirective: "style-src", blockedURL: "inline", documentURL: "https://viralizamos.es/", sample: "color:red" } },
      { type: "deprecation", body: { id: "x" } },
    ]);
    expect(r).toEqual([{ directive: "style-src", blocked: "inline", path: "/", sample: "color:red" }]);
  });
  it("basura → nada", () => {
    expect(parseCspReports(null)).toEqual([]);
    expect(parseCspReports({ "csp-report": { "violated-directive": "<script>" } })).toEqual([]);
    expect(parseCspReports("hola")).toEqual([]);
  });
});

describe("proxy (#340)", () => {
  it("las notificaciones de pago, los crons y la CSP no refrescan la sesión", () => {
    expect(skipsSession("/api/pagos/adyen")).toBe(true);
    expect(skipsSession("/api/cron/views")).toBe(true);
    expect(skipsSession("/api/csp-report")).toBe(true);
    expect(skipsSession("/api/push/avisos")).toBe(true);
    expect(skipsSession("/api/vista-previa")).toBe(false);
    expect(skipsSession("/app/admin")).toBe(false);
  });
});

describe("proxy: rutas que leen la sesión", () => {
  it("el panel, el acceso y la API sí", () => {
    for (const p of ["/app", "/app/creador/campanas/x", "/entrar", "/registro", "/recuperar", "/auth/confirmar", "/api/vista-previa"]) expect(needsSession(p)).toBe(true);
  });
  it("la web pública no (y /apple-icon o /apply no son /app)", () => {
    for (const p of ["/", "/creadores", "/precios", "/legal", "/contacto", "/apple-icon", "/apply", "/entrarx", "/authors"]) expect(needsSession(p)).toBe(false);
  });
  it("con la vista previa de borradores activa, también la web pública", () => {
    expect(needsSession("/precios", true)).toBe(true);
  });
});
