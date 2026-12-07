import { beforeEach, describe, expect, it, vi } from "vitest";
import { payoutHeldText } from "@/lib/publication";

vi.mock("server-only", () => ({}));
const rpc = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc }) }));
vi.mock("@/lib/db", () => ({ reportError: vi.fn() }));
vi.mock("@/lib/config", () => ({
  getPanelContent: async () => ({ payout_min_eur: 50 }),
  getCommissions: async () => ({ payout_wait_days: 30, early_payout_pct: 7.5, early_payout_min_eur: 50, bank_transfer_fee_eur: 2.5 }),
}));

const { getPayoutState, heldNoticeText } = await import("@/lib/creator/payout-state");

const FISCAL = { tax_id: "12345678Z", iban: "LT123250012345678901" };
const quote = (q: Record<string, unknown>, held: string[] = []) =>
  rpc.mockImplementation(async (fn: string) => (fn === "creator_payout_quote" ? { data: q, error: null } : fn === "payout_held_campaigns" ? { data: held, error: null } : { data: null, error: null }));
const plain = (t: string | null) => (t ?? "").replace(/\s/g, " ");

describe("Mi cartera con dinero retenido (M3, AD3c, L-UI1)", () => {
  beforeEach(() => rpc.mockReset());

  it("el botón y «Recibirás X» van sin lo retenido; lo retenido se enseña con sus campañas", async () => {
    // creator_payout_quote ya devuelve matured/young sin lo retenido: 60 € madurados con 40 € retenidos → 20 €.
    quote({ matured_cents: 2000, young_cents: 0, held_cents: 4000 }, ["Verano"]);
    const s = await getPayoutState("u1", FISCAL, []);
    expect(s.matured).toBe(2000);
    expect(s.canRequest).toBe(false);
    expect(s.held).toBe(4000);
    expect(s.heldCampaigns).toEqual(["Verano"]);
    expect(plain(s.heldText)).toMatch(/^40 € retenidos: no entran en tus cobros\. /);
    expect(s.heldText).toContain(payoutHeldText(["Verano"]));
  });

  it("sin nada retenido no se pregunta por las campañas", async () => {
    quote({ matured_cents: 12000, young_cents: 0 });
    const s = await getPayoutState("u1", FISCAL, []);
    expect(s.held).toBe(0);
    expect(s.heldText).toBeNull();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(s.canRequest).toBe(true);
  });

  it("también con un cobro ya pedido (el aviso del botón desaparecía al recargar la página)", async () => {
    quote({ matured_cents: 0, young_cents: 0, held_cents: 1500 }, ["A", "B"]);
    const s = await getPayoutState("u1", FISCAL, [{ status: "requested" as const }]);
    expect(s.openPayout).toBeTruthy();
    expect(s.heldText).toContain(payoutHeldText(["A", "B"]));
  });

  it("si no se pueden leer las campañas, se enseña igualmente el importe retenido", async () => {
    rpc.mockImplementation(async (fn: string) => (fn === "creator_payout_quote" ? { data: { matured_cents: 0, held_cents: 900 }, error: null } : { data: null, error: { message: "x" } }));
    const s = await getPayoutState("u1", FISCAL, []);
    expect(s.heldCampaigns).toEqual([]);
    expect(plain(s.heldText)).toBe("9 € retenidos: no entran en tus cobros. Son de vídeos que ya no encontramos publicados en tu cuenta: vuelve a publicarlos o escríbenos desde Ayuda.");
    expect(plain(heldNoticeText(100, []))).toMatch(/^1 € retenidos/);
  });
});
