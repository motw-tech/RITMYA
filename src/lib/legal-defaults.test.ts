import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LEGAL_DEFAULTS } from "@/lib/legal-defaults";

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
    for (const n of names) expect(LEGAL_DEFAULTS.cookies, n).toContain(`**${n}**`);
  });

  it("también el almacenamiento local que usa la web", () => {
    for (const n of ["vz-auth-motion", "vz-upload", "__prerender_bypass"]) expect(LEGAL_DEFAULTS.cookies).toContain(n);
  });

  it("vz_view_as caduca a las 2 horas (no «dura la sesión»)", () => {
    expect(LEGAL_DEFAULTS.cookies).toMatch(/vz_view_as[^\n]*2 horas/);
  });

  it("la privacidad declara la pasarela de pago y los datos del acceso con redes", () => {
    for (const p of ["Supabase", "Vercel", "Resend", "Apify", "Redsys", "Adyen", "Google", "Discord"]) expect(LEGAL_DEFAULTS.privacidad).toContain(p);
  });
});
