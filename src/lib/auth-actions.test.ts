import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Acciones de acceso con el cliente de Supabase simulado (#365): enlaces de /auth/confirmar (verifyEmailLink), contraseña
 * nueva tras la recuperación (setNewPassword), cierre de sesión y la vuelta de OAuth (/auth/callback).
 */

class Redirected extends Error {
  constructor(public to: string) {
    super(`redirect ${to}`);
  }
}

const state = vi.hoisted(() => ({
  verifyOtp: { data: { session: null as unknown, user: null as unknown }, error: null as null | { code: string; message: string } },
  user: null as null | { id: string; email: string },
  recovery: false,
  updateUserError: null as null | { code: string; message: string },
  signOutScopes: [] as string[],
  draftDisabled: 0,
  marked: [] as string[],
  exchange: { data: { user: { id: "u1" } } as { user: { id: string }; redirectType?: string }, error: null as null | { code: string; message: string } },
  viewAsEnded: 0,
  signIn: { data: { user: { id: "u1" } as null | { id: string } }, error: null as null | { code: string; message: string } },
  role: "artist" as string | null,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  RedirectType: { push: "push", replace: "replace" },
  redirect: (to: string) => {
    throw new Redirected(to);
  },
}));
vi.mock("next/headers", () => ({ draftMode: async () => ({ disable: () => void state.draftDisabled++, isEnabled: false }) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      verifyOtp: async () => state.verifyOtp,
      updateUser: async () => ({ error: state.updateUserError }),
      signOut: async (o?: { scope?: string }) => {
        state.signOutScopes.push(o?.scope ?? "global");
        return { error: null };
      },
      exchangeCodeForSession: async () => state.exchange,
      signInWithPassword: async () => state.signIn,
    },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      insert: async () => ({ error: null }),
      update: () => ({ eq: async () => ({ error: null }) }),
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.role ? { role: state.role } : null, error: null }) }) }),
    }),
  }),
}));
vi.mock("@/lib/auth", () => ({ getAuthUser: async () => state.user, getSession: async () => null, homeFor: (r: string) => (r === "artist" ? "/app/artista" : r === "admin" ? "/app/admin" : "/app/creador"), startFor: (r: string) => (r === "artist" ? "/app/artista" : r === "admin" ? "/app/admin" : "/app/creador/campanas") }));
vi.mock("@/lib/recovery-cookie", () => ({
  hasRecovery: async () => state.recovery,
  markRecovery: async (id: string) => void state.marked.push(id),
  clearRecovery: async () => undefined,
}));
vi.mock("@/lib/referrals", () => ({ applyReferral: async () => undefined, REF_RE: /^[a-z0-9]{4,20}$/i }));
vi.mock("@/lib/rate-limit", () => ({
  clearLimit: async () => undefined,
  clientIp: async () => "203.0.113.1",
  emailKey: (s: string, e: string) => `${s}:${e}`,
  ipKey: (s: string, ip: string) => `${s}:${ip}`,
  hitAll: async () => true,
  hitLimit: async () => true,
  underLimit: async () => true,
  LIMITS: {},
  RATE_LIMITED: "Demasiados intentos",
}));
vi.mock("@/lib/view-as", () => ({
  endViewAs: async () => {
    state.viewAsEnded++;
    return false;
  },
}));
vi.mock("@/lib/terms", () => ({ getTermsVersion: async () => "2026-11-04" }));
vi.mock("@/lib/push/cookie", () => ({ forgetPushDevices: async () => undefined }));
vi.mock("@/lib/email", () => ({ sendEmail: async () => undefined, simpleMail: () => ({}) }));
vi.mock("@/lib/env", () => ({ siteUrl: () => "https://viralizamos.test" }));

const actions = await import("@/app/(auth)/actions");
const callback = await import("@/app/(auth)/auth/callback/route");

async function redirectOf(p: Promise<unknown>): Promise<string | unknown> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof Redirected) return e.to;
    throw e;
  }
}
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const TOKEN = "a".repeat(40);

beforeEach(() => {
  state.verifyOtp = { data: { session: null, user: null }, error: null };
  state.user = null;
  state.recovery = false;
  state.updateUserError = null;
  state.signOutScopes = [];
  state.draftDisabled = 0;
  state.marked = [];
  state.exchange = { data: { user: { id: "u1" } }, error: null };
  state.viewAsEnded = 0;
  state.signIn = { data: { user: { id: "u1" } }, error: null };
  state.role = "artist";
});

describe("verifyEmailLink (/auth/confirmar)", () => {
  it("cambio de email: tras el primero de los dos enlaces vuelve con email=pendiente (#333)", async () => {
    const to = await redirectOf(actions.verifyEmailLink({}, form({ token_hash: TOKEN, type: "email_change", next: "/app/creador/cuenta?email=confirmado" })));
    expect(to).toBe("/app/creador/cuenta?email=pendiente");
  });

  it("cambio de email completado: email=confirmado", async () => {
    state.verifyOtp = { data: { session: { access_token: "x" }, user: { email: "nuevo@x.es", new_email: null } }, error: null };
    const to = await redirectOf(actions.verifyEmailLink({}, form({ token_hash: TOKEN, type: "email_change", next: "/app/creador/cuenta?email=confirmado" })));
    expect(to).toBe("/app/creador/cuenta?email=confirmado");
  });

  it("recuperación: marca la sesión y lleva a la contraseña nueva", async () => {
    state.verifyOtp = { data: { session: { access_token: "x" }, user: { id: "u1" } }, error: null };
    expect(await redirectOf(actions.verifyEmailLink({}, form({ token_hash: TOKEN, type: "recovery" })))).toBe("/auth/nueva-contrasena");
    expect(state.marked).toEqual(["u1"]);
  });

  it("un next peligroso se cambia por /app", async () => {
    state.verifyOtp = { data: { session: { access_token: "x" }, user: { id: "u1" } }, error: null };
    expect(await redirectOf(actions.verifyEmailLink({}, form({ token_hash: TOKEN, type: "magiclink", next: "//evil.com" })))).toBe("/app");
  });

  it("enlace caducado: error sin redirigir", async () => {
    state.verifyOtp = { data: { session: null, user: null }, error: { code: "otp_expired", message: "expired" } };
    const r = (await redirectOf(actions.verifyEmailLink({}, form({ token_hash: TOKEN, type: "magiclink" })))) as { error?: string; code?: string };
    expect(r.code).toBe("otp_expired");
    expect(r.error).toBeTruthy();
  });

  it("token o tipo no válidos", async () => {
    const r = (await actions.verifyEmailLink({}, form({ token_hash: "corto", type: "magiclink" }))) as { error?: string };
    expect(r.error).toMatch(/no es válido/);
  });
});

describe("setNewPassword (#306)", () => {
  const pw = { password: "Segura#2026", confirm: "Segura#2026" };

  it("sin enlace de recuperación reciente no deja cambiarla sin la actual", async () => {
    state.user = { id: "u1", email: "a@x.es" };
    const r = await actions.setNewPassword({}, form(pw));
    expect(r.error).toMatch(/enlace de recuperación reciente/);
  });

  it("con la marca de recuperación la cambia y cierra las demás sesiones", async () => {
    state.user = { id: "u1", email: "a@x.es" };
    state.recovery = true;
    expect(await redirectOf(actions.setNewPassword({}, form(pw)))).toBe("/app");
    expect(state.signOutScopes).toEqual(["others"]);
  });

  it("contraseñas distintas o débiles", async () => {
    state.user = { id: "u1", email: "a@x.es" };
    state.recovery = true;
    expect((await actions.setNewPassword({}, form({ password: "Segura#2026", confirm: "otra" }))).error).toMatch(/no coinciden/);
    expect((await actions.setNewPassword({}, form({ password: "corta", confirm: "corta" }))).error).toBeTruthy();
  });

  it("sin sesión: el enlace ha caducado", async () => {
    expect((await actions.setNewPassword({}, form(pw))).error).toMatch(/caducado/);
  });
});

describe("signOut (#357, #359)", () => {
  it("cierra solo la sesión de este navegador y la vista previa de borradores", async () => {
    expect(await redirectOf(actions.signOut())).toBe("/entrar?salida=1");
    expect(state.signOutScopes).toEqual(["local"]);
    expect(state.draftDisabled).toBe(1);
  });
});

describe("signIn: destino tras entrar con email", () => {
  const creds = { email: "ana@example.com", password: "x" };
  it("con el destino por defecto, directamente a su panel", async () => {
    expect(await redirectOf(actions.signIn({}, form(creds)))).toBe("/app/artista");
    state.role = "admin";
    expect(await redirectOf(actions.signIn({}, form({ ...creds, next: "/app" })))).toBe("/app/admin");
  });
  it("con otro destino, a ese destino (validado)", async () => {
    expect(await redirectOf(actions.signIn({}, form({ ...creds, next: "/app/creador/campanas" })))).toBe("/app/creador/campanas");
    expect(await redirectOf(actions.signIn({}, form({ ...creds, next: "//evil.com" })))).toBe("/app/artista");
  });
  it("sin perfil legible: a /app, que decide", async () => {
    state.role = null;
    expect(await redirectOf(actions.signIn({}, form(creds)))).toBe("/app");
  });
  it("credenciales incorrectas: error sin redirigir", async () => {
    state.signIn = { data: { user: null }, error: { code: "invalid_credentials", message: "Invalid login credentials" } };
    const r = (await redirectOf(actions.signIn({}, form(creds)))) as { error?: string; code?: string };
    expect(r.code).toBe("invalid_credentials");
  });
});

describe("/auth/callback", () => {
  const get = (q: string) => callback.GET(new Request(`https://viralizamos.test/auth/callback?${q}`) as never);

  it("los enlaces con token_hash van a la página intermedia sin gastarse", async () => {
    const r = await get(`token_hash=${TOKEN}&type=magiclink&next=/app/creador`);
    expect(r.headers.get("location")).toBe(`https://viralizamos.test/auth/confirmar?token_hash=${TOKEN}&type=magiclink&next=%2Fapp%2Fcreador`);
  });

  it("OAuth con code: entra y vuelve al next seguro", async () => {
    expect((await get("code=abc&next=/app/artista")).headers.get("location")).toBe("https://viralizamos.test/app/artista");
    expect((await get("code=abc&next=https://evil.com")).headers.get("location")).toBe("https://viralizamos.test/app");
  });

  it("error del proveedor o sin parámetros: a /entrar con el error", async () => {
    expect((await get("error=access_denied")).headers.get("location")).toMatch(/^https:\/\/viralizamos\.test\/entrar\?error=/);
    expect((await get("")).headers.get("location")).toMatch(/\/entrar\?error=enlace/);
  });

  it("recuperación con code: marca, termina el modo vista y va a la contraseña nueva", async () => {
    state.exchange = { data: { user: { id: "u1" }, redirectType: "recovery" }, error: null };
    expect((await get("code=abc&next=/auth/nueva-contrasena")).headers.get("location")).toBe("https://viralizamos.test/auth/nueva-contrasena");
    expect(state.marked).toEqual(["u1"]);
    expect(state.viewAsEnded).toBe(1);
  });

  it("enlace con code abierto en otro navegador", async () => {
    state.exchange = { data: { user: { id: "u1" } }, error: { code: "pkce_code_verifier_not_found", message: "x" } };
    // Recuperación: a /recuperar con el aviso, no a /entrar.
    expect((await get("code=abc&next=/auth/nueva-contrasena")).headers.get("location")).toBe("https://viralizamos.test/recuperar?error=pkce_code_verifier_not_found");
    // Alta: el email ya está confirmado.
    expect((await get("code=abc&next=/app&alta=1")).headers.get("location")).toBe("https://viralizamos.test/entrar?error=email_confirmado&next=%2Fapp");
    expect((await get("code=abc&next=/app")).headers.get("location")).toBe("https://viralizamos.test/entrar?error=pkce_code_verifier_not_found&next=%2Fapp");
    expect(state.viewAsEnded).toBe(0);
  });

  it("recuperación caducada: directamente a /recuperar", async () => {
    expect((await get("error=access_denied&error_code=otp_expired&next=/auth/nueva-contrasena")).headers.get("location")).toBe("https://viralizamos.test/recuperar?error=otp_expired");
  });

  it("primer enlace de un cambio de email (plantilla por defecto): aviso de que falta el otro correo", async () => {
    const r = await get("message=Confirmation+link+accepted.+Please+proceed+to+confirm+link+sent+to+the+other+email&next=/app/creador/cuenta?email=confirmado");
    expect(r.headers.get("location")).toBe("https://viralizamos.test/app/creador/cuenta?email=pendiente");
  });
});
