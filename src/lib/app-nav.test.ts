import { describe, expect, it } from "vitest";
import { backAction, isAncestorNav, isForwardNav } from "@/lib/app-nav";

const O = "https://www.ritmya.com";
const roots = ["/app/creador", "/app/creador/mis-campanas", "/app/creador/campanas", "/app/creador/cuenta"];
const u = (p: string) => new URL(p, O);

describe("isForwardNav (pantallas que entran deslizándose en la app)", () => {
  it("abrir una campaña o un apartado interior entra desde la derecha", () => {
    expect(isForwardNav("/app/creador/campanas", u("/app/creador/campanas/123"), O, roots, "/app/creador/campanas")).toBe(true);
    expect(isForwardNav("/app/creador/cuenta", u("/app/creador/referidos"), O, roots, "/app/creador/campanas")).toBe(true);
  });
  it("pestañas, la pantalla de la que se viene, apartados y otras webs no", () => {
    expect(isForwardNav("/app/creador/campanas/123", u("/app/creador/cuenta"), O, roots, "/app/creador/campanas")).toBe(false);
    expect(isForwardNav("/app/creador/campanas/123", u("/app/creador/campanas"), O, roots, "/app/creador/campanas")).toBe(false);
    expect(isForwardNav("/app/creador/mis-campanas", u("/app/creador/mis-campanas?apartado=pendientes"), O, roots, "/app/creador/campanas")).toBe(false);
    expect(isForwardNav("/app/creador/campanas", u("https://www.tiktok.com/@a"), O, roots, "/app/creador/campanas")).toBe(false);
    expect(isForwardNav("/app/creador/campanas", u("/legal"), O, roots, "/app/creador/campanas")).toBe(false);
    expect(isForwardNav("/app/artista/campanas/1", u("/app/artista/campanas/1/export"), O, roots, "/app/artista/campanas")).toBe(false);
  });
});

describe("isAncestorNav («Volver a…» dentro de la página)", () => {
  it("una pantalla de la que cuelga la actual es volver", () => {
    expect(isAncestorNav("/app/artista/campanas/1/editar", u("/app/artista/campanas/1"), O)).toBe(true);
    expect(isAncestorNav("/app/artista/campanas/1/informe", u("/app/artista/campanas/1"), O)).toBe(true);
    expect(isAncestorNav("/app/artista/eventos/nuevo", u("/app/artista/eventos"), O)).toBe(true);
    expect(isAncestorNav("/app/artista/eventos/9/editar", u("/app/artista/eventos/9/"), O)).toBe(true);
  });
  it("hijas, hermanas, la raíz del panel y otras webs no", () => {
    expect(isAncestorNav("/app/artista/campanas/1", u("/app/artista/campanas/1/editar"), O)).toBe(false);
    expect(isAncestorNav("/app/artista/campanas/1", u("/app/artista/campanas/12"), O)).toBe(false);
    expect(isAncestorNav("/app/artista/campanas/1", u("/app/artista"), O)).toBe(false);
    expect(isAncestorNav("/app/artista/campanas/1", u("https://www.tiktok.com/app/artista/campanas"), O)).toBe(false);
    expect(isAncestorNav("/app/artista/campanas/1", u("/app/artista/campanas/1"), O)).toBe(false);
  });
});

describe("backAction (Atrás de Android)", () => {
  const home = "/app/creador/campanas";
  it("con una hoja abierta, la cierra primero", () => {
    expect(backAction("/app/creador/campanas", roots, home, true)).toBe("close");
    expect(backAction("/app/creador/campanas/123", roots, home, true)).toBe("close");
  });
  it("en una pantalla interior vuelve; nunca cierra la app", () => {
    expect(backAction("/app/creador/campanas/123", roots, home, false)).toBe("back");
    expect(backAction("/app/creador/referidos", roots, home, false)).toBe("back");
  });
  it("en otra pestaña raíz va a la de inicio, y solo desde inicio sale", () => {
    expect(backAction("/app/creador/cuenta", roots, home, false)).toBe("home");
    expect(backAction("/app/creador/mis-campanas/", roots, home, false)).toBe("home");
    expect(backAction("/app/creador/campanas", roots, home, false)).toBe("exit");
    expect(backAction("/app/creador/campanas/", roots, home, false)).toBe("exit");
  });
});
