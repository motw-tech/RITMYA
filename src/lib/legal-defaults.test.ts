import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { effectiveLegalDate, LEGAL_DEFAULTS } from "@/lib/legal-defaults";

/** Todos los .ts/.tsx de src (sin tests), para buscar las cookies que pone el código. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === "__tests__" ? [] : sources(p);
    return /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) ? [p] : [];
  });
}

describe("textos legales por defecto (#335)", () => {
  it("la política de cookies nombra todas las cookies propias del código (vz_…)", () => {
    const names = new Set<string>();
    for (const f of sources(join(process.cwd(), "src"))) {
      if (f.endsWith("legal-defaults.ts")) continue;
      for (const m of readFileSync(f, "utf8").matchAll(/["'`](vz_[a-z_]+)["'`]/g)) names.add(m[1]);
    }
    expect(names.size).toBeGreaterThan(0);
    // Solo en desarrollo (/api/dev/app-preview da 404 en producción): no llega nunca a los usuarios.
    names.delete("vz_app_preview");
    for (const n of names) expect(LEGAL_DEFAULTS.cookies, n).toContain(`**${n}**`);
  });

  it("también el almacenamiento local que usa la web", () => {
    for (const n of ["vz-auth-motion", "vz-upload", "__prerender_bypass"]) expect(LEGAL_DEFAULTS.cookies).toContain(n);
  });

  it("vz_view_as caduca a las 2 horas (no «dura la sesión»)", () => {
    expect(LEGAL_DEFAULTS.cookies).toMatch(/vz_view_as[^\n]*2 horas/);
  });

  it("la privacidad declara la pasarela de pago y los datos del acceso con redes", () => {
    for (const p of ["Supabase", "Vercel", "Resend", "Apify", "Chartex", "Redsys", "Adyen", "Google", "Discord", "Apple Push Notification"]) expect(LEGAL_DEFAULTS.privacidad).toContain(p);
    // PayPal ya no se usa para pagar (17/11/2026).
    expect(LEGAL_DEFAULTS.privacidad).not.toContain("PayPal (Europe)");
  });
});

describe("versión de los textos legales (#334)", () => {
  const all = { aviso: "a", privacidad: "p", cookies: "c", terminos: "t", "terminos-artistas": "ta" };
  it("es la fecha de la última publicación si todas las secciones son propias", () => {
    expect(effectiveLegalDate({ updated_at: "2026-11-10", sections: all }, "2026-12-01")).toBe("2026-11-10");
  });
  it("si alguna sección sigue al texto por defecto y este es más reciente, manda la fecha de los textos por defecto", () => {
    expect(effectiveLegalDate({ updated_at: "2026-11-10", sections: { ...all, cookies: "" } }, "2026-12-01")).toBe("2026-12-01");
    expect(effectiveLegalDate({ updated_at: "2026-11-10", sections: { ...all, cookies: "  " } }, "2026-11-01")).toBe("2026-11-10");
  });
});
