import { beforeEach, describe, expect, it, vi } from "vitest";

// evaluateBonuses con el cliente de Supabase simulado (#314): avisos únicos aunque se relance la tarea, errores por
// vídeo contados sin parar el resto y aviso de bonus sin saldo.
vi.mock("server-only", () => ({}));

const sent: { to: string; title: string }[] = [];
const claimed = new Set<string>();
/** true: Resend falla (el aviso se tiene que reintentar en la siguiente pasada). */
let failMail = false;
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
  for (const m of ["select", "in", "eq", "limit", "order", "is", "not", "range"]) q[m] = () => q;
  q.maybeSingle = async () => ({ data, error: null });
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data, error: null }).then(ok);
  return q;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => query(t),
    // bonuses_to_evaluate (lista de bonus en juego, paginada con .range); el resto, por vídeo.
    rpc: (name: string, args: { p_video: string }) => (name === "bonuses_to_evaluate" ? query("campaign_videos") : Promise.resolve(rpcResults[args.p_video] ?? { data: { result: "waiting" }, error: null })),
    auth: { admin: { getUserById: async () => ({ data: { user: { email: "creadora@test.local" } } }) } },
  }),
}));
vi.mock("@/lib/email", () => ({
  adminRecipients: async () => ["admin@test.local"],
  sendEmail: async (m: { to: string; title: string }) => {
    sent.push(m);
    return failMail ? { ok: false, error: "Resend 500" } : { ok: true };
  },
  sendEmails: async (ms: { to: string; title: string }[]) => {
    sent.push(...ms);
    return { sent: ms.length, total: ms.length, failed: 0, skipped: 0, errors: [] };
  },
  mailDone: (r: { ok: boolean; skipped?: boolean }) => r.ok || !!r.skipped,
  simpleMail: (to: string, title: string) => ({ to, title }),
}));
vi.mock("@/lib/cron/run", () => ({
  // Un correo por destinatario (LOG-09): como sendEmails, los apunta y salen todos.
  sendEachOnce: async (_key: string, ms: { to: string; title: string }[]) => {
    sent.push(...ms);
    return true;
  },
  claimNotice: async (key: string) => {
    if (claimed.has(key)) return false;
    claimed.add(key);
    return true;
  },
  // Como el real: ya reservado = hecho; si el envío no sale, se libera para reintentarlo.
  sendOnce: async (key: string, send: () => Promise<boolean>) => {
    if (claimed.has(key)) return true;
    claimed.add(key);
    let done = false;
    try {
      done = await send();
    } catch {
      done = false;
    }
    if (!done) claimed.delete(key);
    return done;
  },
}));
vi.mock("@/lib/notify", () => ({
  userEmail: async () => "creadora@test.local",
  deliverableEmail: (e: string | null | undefined) => e ?? null,
}));
const orgNotices: { title: string; kind?: string }[] = [];
vi.mock("@/lib/campaign-flow", () => ({
  notifyOrg: vi.fn(async (_org: string, title: string, _text: string, _href: string, opts?: { kind?: string }) => {
    orgNotices.push({ title, kind: opts?.kind });
  }),
  notifyPublicationCharge: vi.fn(),
  notifyBudgetThreshold: vi.fn(async () => undefined),
  campaignBudget: async () => ({ budget_cents: 100000, spent_cents: 50000 }),
  orgBalance: async () => 20000,
  // Avisos al artista en bruto (auditoría 14/11/2026).
  // En bruto con un 20 % de servicio (÷ 0,80): 24 € netos se ven a 30 €.
  orgMoney: async () => (cents: number | null | undefined) => `${Math.round((cents ?? 0) / 80)} €`,
  campaignMoney: async () => (cents: number | null | undefined) => `${Math.round((cents ?? 0) / 80)} €`,
  orgLeftMoney: async () => (cents: number | null | undefined) => `${Math.round((cents ?? 0) / 80)} €`,
}));
vi.mock("@/lib/scraping/apify-posts", () => ({ apifyConfigured: () => false, postsConfigured: () => false, anyPostsConfigured: () => false, fetchPosts: vi.fn() }));
vi.mock("@/lib/campaign-settings", () => ({ getCampaignFlow: async () => ({ auto_verify: false, publish_grace_hours: 24, bonus_day: 45 }) }));
vi.mock("@/lib/db", () => ({ reportError: vi.fn(), toJson: (v: unknown) => v }));

beforeEach(() => {
  sent.length = 0;
  orgNotices.length = 0;
  claimed.clear();
  failMail = false;
  rpcResults = {
    v1: { data: { result: "reached" } },
    v2: { error: { message: "fallo" } },
    v3: { data: { result: "no_balance", first: true, cents: 3000, balance_cents: 0 } },
  };
});

describe("evaluateBonuses · sin views medidas y día del bonus configurable", () => {
  it("avisa a Ritmya una sola vez de un bonus sin medir y usa bonus_day en los correos", async () => {
    rpcResults = { v1: { data: { result: "granted" } }, v2: { data: { result: "waiting_measure" } }, v3: { data: { result: "waiting" } } };
    const { evaluateBonuses } = await import("@/lib/views");
    await evaluateBonuses();
    await evaluateBonuses();
    expect(sent.filter((m) => m.to === "admin@test.local" && m.title.startsWith("Bonus sin views medidas")).length).toBe(1);
    expect(sent.filter((m) => m.to === "creadora@test.local").map((m) => m.title)).toEqual(["Bonus disponible · Campaña"]);
  });
});

describe("payPendingPublications", () => {
  it("cuenta los pagos hechos, los que siguen sin saldo y los errores", async () => {
    rpcResults = { v1: { data: { paid: true, price_cents: 10000 } }, v2: { data: { paid: false, no_balance: true } }, v3: { error: { message: "fallo" } } };
    const { payPendingPublications } = await import("@/lib/views");
    const r = await payPendingPublications();
    expect(r).toEqual({ pending_payments: 3, paid: 1, waiting_balance: 1, errors: 1, deferred: 0 });
    expect(sent.filter((m) => m.to === "creadora@test.local").map((m) => m.title)).toEqual(["Pago recibido · Campaña"]);
  });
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

describe("sendOnce en los avisos programados", () => {
  it("si el correo al creador falla, se reintenta en la siguiente pasada y después no se repite", async () => {
    rpcResults = { v1: { data: { result: "granted" } }, v2: { data: { result: "waiting" } }, v3: { data: { result: "waiting" } } };
    const { evaluateBonuses } = await import("@/lib/views");
    failMail = true;
    await evaluateBonuses();
    expect(claimed.has("bonus-granted:v1")).toBe(false);
    failMail = false;
    await evaluateBonuses();
    await evaluateBonuses();
    expect(sent.filter((m) => m.to === "creadora@test.local").length).toBe(2);
    expect(claimed.has("bonus-granted:v1")).toBe(true);
  });
});

describe("evaluateBonuses · avisos de cargo y de bonus perdido (G6)", () => {
  it("avisa a la organización del cargo del bonus y al creador, una sola vez, del bonus anulado o perdido", async () => {
    rpcResults = {
      v1: { data: { result: "reached", charged: true, cents: 2400 } },
      v2: { data: { result: "missed" } },
      v3: { data: { result: "void", reason: "creator_deleted" } },
    };
    const { evaluateBonuses } = await import("@/lib/views");
    await evaluateBonuses();
    const charges = orgNotices.filter((n) => n.kind === "charge").map((n) => n.title);
    expect(charges).toHaveLength(1);
    // El artista ve el cargo en bruto (2.400 c netos → 30 €), como en Saldo y facturas.
    expect(charges[0]).toMatch(/^Cargo de 30\s€ · bonus por views en Campaña$/);
    await evaluateBonuses();
    // El aviso de bonus perdido sale una sola vez aunque se relance; a una cuenta dada de baja, ninguno.
    expect(sent.filter((m) => m.to === "creadora@test.local" && m.title.startsWith("Sin bonus")).length).toBe(1);
    expect(claimed.has("bonus-void:v3")).toBe(false);
  });
});
