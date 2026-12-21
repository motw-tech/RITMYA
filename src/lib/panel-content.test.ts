import { describe, expect, it } from "vitest";
import { DEFAULT_PANEL, mergePanel, PANEL_TEXT_VERSION } from "@/lib/panel-content";

describe("mergePanel (N6: textos del panel guardados frente a los del código)", () => {
  it("sin nada guardado, los de por defecto", () => {
    expect(mergePanel(null)).toEqual(DEFAULT_PANEL);
    expect(mergePanel([])).toEqual(DEFAULT_PANEL);
  });

  it("una Ayuda guardada con una versión anterior no tapa la del código", () => {
    const old = { help_faq: [{ category: "Cobros", q: "¿Hay alguna comisión?", a: "Una sola comisión de 7,5 %" }], help_rules: ["vieja"], payout_note: "vieja", support_email: "soporte@ejemplo.com" };
    const p = mergePanel(old);
    expect(p.help_faq).toEqual(DEFAULT_PANEL.help_faq);
    expect(p.help_rules).toEqual(DEFAULT_PANEL.help_rules);
    expect(p.payout_note).toBe(DEFAULT_PANEL.payout_note);
    // Lo demás sí se respeta.
    expect(p.support_email).toBe("soporte@ejemplo.com");
    expect(p.text_version).toBe(PANEL_TEXT_VERSION);
  });

  it("guardada con la versión actual, manda lo del admin", () => {
    const p = mergePanel({ text_version: PANEL_TEXT_VERSION, help_rules: ["Solo una norma"] });
    expect(p.help_rules).toEqual(["Solo una norma"]);
    expect(p.help_faq).toEqual(DEFAULT_PANEL.help_faq);
  });

  it("un campo con otro tipo toma el valor por defecto", () => {
    const p = mergePanel({ text_version: PANEL_TEXT_VERSION, help_faq: null, payout_min_eur: "25", ranking_prizes: "x" });
    expect(p.help_faq).toEqual(DEFAULT_PANEL.help_faq);
    expect(p.payout_min_eur).toBe(DEFAULT_PANEL.payout_min_eur);
    expect(p.ranking_prizes).toEqual(DEFAULT_PANEL.ranking_prizes);
  });

  it("la Ayuda por defecto no repite los textos que Joan marcó como erróneos", () => {
    const all = JSON.stringify([DEFAULT_PANEL.help_faq, DEFAULT_PANEL.help_guides, DEFAULT_PANEL.help_rules]);
    for (const bad of ["Cuentas vinculadas", "Mi dinero", "Ninguna si esperas", "te asigna", "para siempre", "código en la bio", "media de views", "views medias"]) expect(all).not.toContain(bad);
  });
});
