import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Auditoría post-Joan (06/12/2026, auditoria/auditoria-post-joan-2026-12-06.md): arreglos en server actions, avisos y
 * componentes que no tienen entorno de prueba propio (sin DOM ni Supabase en vitest). Se comprueba el código.
 */
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
/** Cuerpo de una función exportada o local (desde su firma hasta la siguiente función de primer nivel). */
const body = (src: string, name: string) => {
  const i = src.search(new RegExp(`(export )?(async )?function ${name}\\(`));
  expect(i, `no encuentro ${name}`).toBeGreaterThanOrEqual(0);
  const rest = src.slice(i + 1);
  const j = rest.search(/\n(export )?(async )?function /);
  return j < 0 ? rest : rest.slice(0, j);
};

describe("auditoría post-Joan", () => {
  it("S1: el presupuesto neto no viaja al navegador (se deduciría el % de servicio)", () => {
    const page = read("app/app/artista/campanas/[id]/page.tsx");
    expect(page).not.toMatch(/budgetNetCents/);
    // Desde A10c, «Bajar o mover» va dentro de «Ampliar presupuesto» (reduce={reduceOption}).
    expect(page).toMatch(/reduceOption = [^\n]*budgetGrossCents: gn\(c\.budget_cents\)/);
    const action = body(read("app/app/artista/actions.ts"), "reduceBudgetOrg");
    expect(action).toMatch(/toOrgGross\(c\.budget_cents, pct\) !== p\.data\.expected_budget_gross_cents/);
    expect(action).toMatch(/reduceCampaignBudget\(actorOf\(g\), p\.data\.campaign_id, net, c\.budget_cents,/);
  });

  it("S2: pedir el cobro con relectura de publicaciones tiene límite diario", () => {
    const src = body(read("app/app/creador/(panel)/dinero/actions.ts"), "requestPayout");
    const limit = src.indexOf("hitLimit(`payoutRecheck:user:");
    expect(limit).toBeGreaterThan(0);
    expect(limit).toBeLessThan(src.indexOf("recheckPublicationsBeforePayout"));
  });

  it("D1: los premios se avisan al artista con el % de la campaña", () => {
    const src = read("lib/prize-settle.ts");
    expect(body(src, "notifySettled")).toMatch(/const money = await campaignMoney\(campaignId, orgId\)/);
    expect(body(src, "notifySettled")).not.toMatch(/Total \$\{formatMoney\(/);
    expect(body(src, "notifyNoBalance")).toMatch(/campaignMoney\(campaignId, r\.org_id!\)\)\(r\.cents/);
  });

  it("P1: la baja por plazo avisa en el panel una sola vez aunque el correo se reintente", () => {
    const src = body(read("lib/campaign-flow.ts"), "notifyDeadlineRemoved");
    expect(src).toMatch(/sendOnce\(`\$\{key\}:org-panel`[\s\S]*email: false/);
    expect(src).toMatch(/sendOnce\(`\$\{key\}:org`[\s\S]*panel: false/);
  });

  it("P5: el aviso de entrega tardía usa la ventana de Parámetros", () => {
    const src = read("lib/cron/jobs.ts");
    expect(src).toContain("Tienes ${extendWindow} h desde el fin del plazo");
    expect(src).not.toContain("Tienes 24 h desde el fin del plazo");
  });

  it("F4: un creador suspendido no envía el boost code", () => {
    const src = body(read("app/app/creador/(panel)/campanas/actions.ts"), "sendBoostCode");
    expect(src).toMatch(/creatorCannot\(s\.userId, "campaigns"\)/);
  });

  it("A2: la barra de pestañas no entra deslizando ni vibra dos veces", () => {
    expect(read("components/app/creator/AppShell.tsx")).toMatch(/<nav data-no-slide aria-label="Navegación principal"/);
  });

  it("A3: en el onboarding el permiso de notificaciones lo pide su botón, no la entrada", () => {
    // Desde L-A3 del code review final, se mira en cada cambio de página (usePathname), no solo al montar.
    const src = read("components/app/PushRegistration.tsx");
    expect(src).toMatch(/return !pathname\.startsWith\("\/app\/creador\/onboarding"\);/);
    expect(src).toMatch(/const asks = asksPushOn\(pathname\);/);
    expect(src).toMatch(/if \(asks && \(receive === "prompt"/);
  });
});
