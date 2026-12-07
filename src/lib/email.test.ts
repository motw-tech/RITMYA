import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Envíos a Resend: en serie (límite de 2/s), reintento ante 429 respetando Retry-After y plantillas sin promesas fijas.
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ siteUrl: () => "https://viralizamos.test" }));
const logged: { status: string }[] = [];
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      insert: async (row: { status: string }) => {
        logged.push(row);
        return { error: null };
      },
    }),
  }),
}));
vi.mock("@/lib/db", () => ({ reportError: vi.fn(), toJson: (v: unknown) => v }));

beforeEach(() => {
  logged.length = 0;
  process.env.RESEND_API_KEY = "re_test";
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.RESEND_API_KEY;
});

describe("retryAfterMs", () => {
  it("usa Retry-After en segundos o fecha, con mínimo y tope", async () => {
    const { retryAfterMs } = await import("@/lib/email");
    expect(retryAfterMs("2", 0)).toBe(2000);
    expect(retryAfterMs(null, 0)).toBe(1000);
    expect(retryAfterMs(null, 2)).toBe(4000);
    expect(retryAfterMs("600", 0)).toBe(10_000);
    expect(retryAfterMs(new Date(5_000).toUTCString(), 0, 2_000)).toBe(3000);
  });
});

describe("throttled", () => {
  it("no solapa envíos aunque se lancen a la vez", async () => {
    const { throttled } = await import("@/lib/email");
    let running = 0;
    let max = 0;
    const task = () =>
      throttled(async () => {
        running++;
        max = Math.max(max, running);
        await new Promise((r) => setTimeout(r, 5));
        running--;
      }, 0);
    await Promise.all([task(), task(), task()]);
    expect(max).toBe(1);
  });
});

describe("sendEmail con 429", () => {
  it("reintenta tras el 429 y registra un único envío correcto", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("{}", { status: 429, headers: { "retry-after": "1" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "m1" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { sendEmail, simpleMail } = await import("@/lib/email");
    const p = sendEmail(simpleMail("ana@test.es", "Asunto", "Texto"));
    await vi.runAllTimersAsync();
    const r = await p;
    vi.useRealTimers();
    expect(r.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(logged.map((l) => l.status)).toEqual(["sent"]);
  });
});

describe("plantillas", () => {
  it("perfil aprobado según cuándo se paga, sin plazos inventados", async () => {
    const { creatorApprovedMail } = await import("@/lib/email");
    expect(creatorApprovedMail("a@b.es", "Ana", "approval").text).toContain("cuando la organización aprueba tu vídeo");
    expect(creatorApprovedMail("a@b.es", "Ana", "publication").text).toContain("publicado");
    expect(creatorApprovedMail("a@b.es", "Ana", "publication").text).not.toMatch(/48 horas/);
  });
  it("sin nombre no hay «Hola ,» y la vinculación lleva a Cuenta de TikTok, sin código en la bio", async () => {
    const { memberRemovedMail, accountLinkMail } = await import("@/lib/email");
    expect(memberRemovedMail("a@b.es", "", "Org").text).toContain("Hola,");
    expect(memberRemovedMail("a@b.es", "", "Org").text).not.toContain("Hola ,");
    expect(accountLinkMail("a@b.es", "Ana", "ana", "linked").text).toContain("/app/creador/cuentas-vinculadas");
    for (const s of ["linked", "rejected", "unlinked"] as const) expect(accountLinkMail("a@b.es", "Ana", "ana", s).text).not.toMatch(/bio/);
  });
});

describe("pie legal (10/11/2026)", () => {
  it("todos los correos llevan confidencialidad y protección de datos, en HTML y en texto", async () => {
    const { creatorApprovedMail, memberRemovedMail } = await import("@/lib/email");
    for (const m of [creatorApprovedMail("a@b.es", "Ana", "approval"), memberRemovedMail("a@b.es", "", "Org")]) {
      expect(m.html).toContain("Confidencialidad:");
      expect(m.html).toContain("Protección de datos:");
      expect(m.html).toContain("/legal#privacidad");
      expect(m.text).toContain("Confidencialidad:");
      expect(m.text).toContain("/legal#privacidad");
    }
  });
});

describe("push de los correos (19/11/2026)", () => {
  it("los que llevan al panel del creador: asunto, primer párrafo sin el saludo y la ruta del botón", async () => {
    const { accountLinkMail, simpleMail } = await import("@/lib/email");
    const m = accountLinkMail("a@b.es", "Ana", "ana", "linked");
    expect(m.push?.href).toBe("/app/creador/cuentas-vinculadas");
    expect(m.push?.title).toBe(m.subject);
    expect(m.push?.body).not.toMatch(/^Hola/);
    expect(simpleMail("a@b.es", "Asunto", "Hola Ana, tienes 5 € & un bonus.").push).toEqual({ title: "Asunto", body: "Tienes 5 € & un bonus.", href: "/app/creador" });
  });
  it("los demás no (los de la organización van por sus avisos del panel)", async () => {
    const { simpleMail, mailPush } = await import("@/lib/email");
    expect(simpleMail("a@b.es", "Asunto", "Texto", { label: "Ver", href: "https://viralizamos.test/app/artista" }).push).toBeUndefined();
    expect(simpleMail("a@b.es", "Asunto", "Texto", { label: "Ver", href: "https://viralizamos.test/app/creadores" }).push).toBeUndefined();
    expect(mailPush("Asunto", ["Texto"], undefined, "https://viralizamos.test")).toBeUndefined();
  });
});
