import { beforeEach, describe, expect, it, vi } from "vitest";

// evaluateBonuses con el cliente de Supabase simulado (#314): avisos únicos aunque se relance la tarea, errores por
// vídeo contados sin parar el resto y aviso de bonus sin saldo.
vi.mock("server-only", () => ({}));

const sent: { to: string; title: string }[] = [];
const claimed = new Set<string>();
let rpcResults: Record<string, { data?: unknown; error?: { message: string } }> = {};
const videos = [
  { id: "v1", campaign_id: "c1", creator_id: "u1", bonus_reserved_cents: 3000, bonus_target_views: 20000, views: 25000 },
  { id: "v2", campaign_id: "c1", creator_id: "u1", bonus_reserved_cents: 3000, bonus_target_views: 20000, views: 100 },
  { id: "v3", campaign_id: "c1", creator_id: "u1", bonus_reserved_cents: 3000, bonus_target_views: 20000, views: 30000 },
];

/** Consulta encadenable que resuelve con los datos de la tabla. */
function query(table: string) {
  const data = table === "campaign_videos" ? videos : table === "campaigns" ? { id: "c1", name: "Campaña", org_id: "o1" } : [];
  const q: Record<string, unknown> = {};
  for (const m of ["select", "in", "eq", "limit", "order"]) q[m] = () => q;
  q.maybeSingle = async () => ({ data, error: null });
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data, error: null }).then(ok);
  return q;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => query(t),
    rpc: async (_name: string, args: { p_video: string }) => rpcResults[args.p_video] ?? { data: { result: "waiting" }, error: null },
    auth: { admin: { getUserById: async () => ({ data: { user: { email: "creadora@test.local" } } }) } },
  }),
}));
vi.mock("@/lib/email", () => ({
  adminEmails: () => ["admin@test.local"],
  sendEmail: async (m: { to: string; title: string }) => {
    sent.push(m);
    return { ok: true };
  },
  simpleMail: (to: string, title: string) => ({ to, title }),
}));
vi.mock("@/lib/cron/run", () => ({
  claimNotice: async (key: string) => {
    if (claimed.has(key)) return false;
    claimed.add(key);
    return true;
  },
}));
vi.mock("@/lib/campaign-flow", () => ({ notifyOrg: vi.fn(async () => undefined), notifyPublicationCharge: vi.fn() }));
vi.mock("@/lib/scraping/apify-posts", () => ({ apifyConfigured: () => false, fetchPosts: vi.fn() }));
vi.mock("@/lib/campaign-settings", () => ({ getCampaignFlow: async () => ({ auto_verify: false, publish_grace_hours: 24 }) }));
vi.mock("@/lib/db", () => ({ reportError: vi.fn(), toJson: (v: unknown) => v }));

beforeEach(() => {
  sent.length = 0;
  claimed.clear();
  rpcResults = {
    v1: { data: { result: "reached" } },
    v2: { error: { message: "fallo" } },
    v3: { data: { result: "no_balance", first: true, cents: 3000, balance_cents: 0 } },
  };
});

describe("evaluateBonuses", () => {
  it("avisa una vez al creador, cuenta los errores por vídeo y avisa del bonus sin saldo", async () => {
    const { evaluateBonuses } = await import("@/lib/views");
    const r = await evaluateBonuses();
    expect(r).toMatchObject({ evaluated: 3, errors: 1, reached: 1, no_balance: 1 });
    expect(sent.filter((m) => m.to === "creadora@test.local").map((m) => m.title)).toEqual(["¡Objetivo superado! · Campaña"]);
    expect(sent.some((m) => m.to === "admin@test.local" && m.title.startsWith("Bonus sin saldo"))).toBe(true);
  });
  it("relanzar la tarea no repite los avisos", async () => {
    const { evaluateBonuses } = await import("@/lib/views");
    await evaluateBonuses();
    const n = sent.length;
    await evaluateBonuses();
    expect(sent.length).toBe(n);
  });
});
