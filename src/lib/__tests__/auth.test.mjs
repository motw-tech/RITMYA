// Tests de las piezas de acceso sin dependencias (destinos seguros, política de contraseñas, cookie del modo vista).
// Ejecutar: node --experimental-strip-types --test src/lib/__tests__/
import { test } from "node:test";
import assert from "node:assert/strict";
import { safeNext } from "../safe-next.ts";
import { PASSWORD_RULES, passwordOk, passwordTooLong } from "../password.ts";
import { authCodeEs, authErrorEs } from "../auth-errors.ts";

import { readViewAsWith, signViewAsWith } from "../view-as-sign.ts";
import { amrWithin } from "../auth-amr.ts";
import { readRecoveryWith, signRecoveryWith } from "../recovery-sign.ts";
import { callbackFailPath, emailChangeDone, emailChangeNext } from "../auth-flow.ts";

test("cambio de email: el primero de los dos enlaces deja el cambio pendiente (#333)", () => {
  assert.equal(emailChangeDone({ session: null, user: null }), false);
  assert.equal(emailChangeDone({ session: { access_token: "x" }, user: { email: "viejo@x.es", new_email: "nuevo@x.es" } }), false);
  assert.equal(emailChangeDone({ session: { access_token: "x" }, user: { email: "nuevo@x.es", new_email: "" } }), true);
  assert.equal(emailChangeNext("/app/creador/cuenta?email=confirmado", false), "/app/creador/cuenta?email=pendiente");
  assert.equal(emailChangeNext("/app/creador/cuenta?email=confirmado", true), "/app/creador/cuenta?email=confirmado");
  assert.equal(emailChangeNext("/app/artista/cuenta?tab=1", true), "/app/artista/cuenta?tab=1&email=confirmado");
});

test("vuelta fallida de /auth/callback: recuperación a /recuperar, alta en otro navegador ya confirmada", () => {
  // Enlace de recuperación caducado: directamente a pedir otro, sin pasar por /entrar.
  assert.equal(callbackFailPath("otp_expired", "/auth/nueva-contrasena"), "/recuperar?error=otp_expired");
  assert.equal(callbackFailPath("pkce_code_verifier_not_found", "/auth/nueva-contrasena"), "/recuperar?error=pkce_code_verifier_not_found");
  // Alta abierta en otro navegador: el email ya está confirmado.
  assert.equal(callbackFailPath("pkce_code_verifier_not_found", "/app", true), "/entrar?error=email_confirmado&next=%2Fapp");
  assert.equal(callbackFailPath("bad_code_verifier", "/app", true), "/entrar?error=email_confirmado&next=%2Fapp");
  // Enlace mágico en otro navegador: aviso de abrirlo en el mismo navegador.
  assert.equal(callbackFailPath("pkce_code_verifier_not_found", "/app"), "/entrar?error=pkce_code_verifier_not_found&next=%2Fapp");
  assert.equal(callbackFailPath("otp_expired", "/app", true), "/entrar?error=otp_expired&next=%2Fapp");
  assert.match(authCodeEs("pkce_code_verifier_not_found"), /mismo navegador/);
  assert.match(authCodeEs("bad_code_verifier"), /mismo navegador/);
  assert.match(authCodeEs("email_confirmado"), /confirmado/);
});

const SECRET = "secreto-de-prueba";
const signViewAs = (a, t) => signViewAsWith(SECRET, a, t);
const readViewAs = (v, a, now) => readViewAsWith(SECRET, v, a, now);

test("safeNext rechaza redirecciones abiertas", () => {
  for (const bad of ["@evil.com", ".evil.com", "//evil.com", "/\\evil.com", "https://evil.com", "http:/evil.com", "/\tevil", "javascript:alert(1)", "", "  ", null, undefined, 42, "/%2F%2Fevil.com/../..", "/entrar", "/", "/apple", "\\\\evil.com"]) {
    const r = safeNext(bad);
    assert.equal(r, "/app", `debería rechazar ${JSON.stringify(bad)} (dio ${r})`);
  }
});

test("safeNext acepta rutas internas del panel y conserva la query", () => {
  assert.equal(safeNext("/app/creador/campanas"), "/app/creador/campanas");
  assert.equal(safeNext("/app/creador/campanas?tab=x&y=1"), "/app/creador/campanas?tab=x&y=1");
  assert.equal(safeNext("/app"), "/app");
  assert.equal(safeNext("/auth/nueva-contrasena"), "/auth/nueva-contrasena");
  assert.equal(safeNext("/app/../entrar"), "/app");
  assert.equal(safeNext("/otra", "/app/admin"), "/app/admin");
});

test("política de contraseñas: como Supabase (solo A-Z, a-z, 0-9 y sus símbolos), espacios y longitud", () => {
  const rule = (k) => PASSWORD_RULES.find((r) => r.key === k).test;
  assert.equal(rule("upper")("ü"), false);
  assert.equal(rule("upper")("Ü"), false, "Supabase solo cuenta A-Z");
  assert.equal(rule("upper")("Ç"), false);
  assert.equal(rule("upper")("Á"), false);
  assert.equal(rule("upper")("A"), true);
  assert.equal(rule("lower")("ñ"), false, "Supabase solo cuenta a-z");
  assert.equal(rule("lower")("n"), true);
  assert.equal(rule("symbol")("abc def"), false, "un espacio no cuenta como símbolo");
  assert.equal(rule("symbol")("abc€"), false, "el € no está en los símbolos de Supabase");
  assert.equal(rule("symbol")("abc!"), true);
  assert.equal(rule("symbol")("ñáéíóú"), false, "las tildes no son símbolos");
  assert.equal(passwordOk("Contraseña1!"), true);
  assert.equal(passwordOk("password1"), false);
  assert.equal(passwordOk("PASSWORD1!"), false, "falta minúscula");
  assert.equal(passwordOk("Aa1!"), false);
  assert.equal(passwordTooLong("Aa1!".repeat(18)), false);
  assert.equal(passwordTooLong("Aa1!".repeat(19)), true);
  assert.equal(passwordTooLong("ñ".repeat(37)), true, "72 bytes, no 72 caracteres");
});

test("errores de Supabase en español por código", () => {
  assert.equal(authErrorEs({ code: "invalid_credentials" }), "Email o contraseña incorrectos.");
  assert.match(authErrorEs({ code: "over_email_send_rate_limit" }), /Espera/);
  assert.match(authErrorEs({ code: "desconocido", message: "Something in English" }), /No se ha podido/);
  assert.match(authErrorEs({ status: 429 }), /Demasiados intentos/);
  assert.equal(authCodeEs("<script>"), undefined);
  assert.match(authCodeEs("access_denied"), /cancelado/);
});

test("cookie del modo vista firmada y ligada al admin", () => {
  const admin = "11111111-1111-4111-8111-111111111111";
  const otro = "22222222-2222-4222-8222-222222222222";
  const target = "33333333-3333-4333-8333-333333333333";
  const v = signViewAs(admin, target);
  assert.equal(readViewAs(v, admin), target);
  assert.equal(readViewAs(v, otro), null, "otro admin no puede usarla");
  assert.equal(readViewAs(target, admin), null, "el formato antiguo (solo el id) se ignora");
  const [a, t, exp, sig] = v.split(".");
  assert.equal(readViewAs([a, otro, exp, sig].join("."), admin), null, "manipulada");
  assert.equal(readViewAs([a, t, String(Number(exp) + 999), sig].join("."), admin), null, "caducidad manipulada");
  assert.equal(readViewAs(v, admin, Date.now() + 3 * 3600_000), null, "caducada");
  assert.equal(readViewAsWith("otro-secreto", v, admin), null, "firmada con otro secreto");
});

test("#306 /auth/nueva-contrasena solo con la marca de un enlace de recuperación reciente", () => {
  const user = "22222222-2222-4222-8222-222222222222";
  const other = "33333333-3333-4333-8333-333333333333";
  const now = Date.UTC(2026, 10, 4, 12);
  const mark = signRecoveryWith(SECRET, user, now);
  assert.equal(readRecoveryWith(SECRET, mark, user, now + 60_000), true, "el enlace de «¿Has olvidado tu contraseña?» deja la marca");
  assert.equal(readRecoveryWith(SECRET, mark, user.toUpperCase(), now), true);
  assert.equal(readRecoveryWith(SECRET, undefined, user, now), false, "entrar con contraseña (sin marca) no permite fijar otra sin la actual");
  assert.equal(readRecoveryWith(SECRET, mark, other, now), false, "la marca es de una sola cuenta");
  assert.equal(readRecoveryWith(SECRET, mark, user, now + 31 * 60_000), false, "caduca a los 30 minutos");
  assert.equal(readRecoveryWith("otro-secreto", mark, user, now), false, "no se puede fabricar sin el secreto");
  const [u, exp] = mark.split(".");
  assert.equal(readRecoveryWith(SECRET, `${u}.${Number(exp) + 9999}.${mark.split(".")[2]}`, user, now), false, "ni alargar");
  // amr: un inicio de sesión reciente cuenta para la reautenticación, pero no distingue un enlace de recuperación.
  const sec = now / 1000;
  assert.equal(amrWithin([{ method: "password", timestamp: sec - 60 }], 30, sec), true);
  assert.equal(amrWithin([{ method: "otp", timestamp: sec - 3600 }], 30, sec), false);
  assert.equal(amrWithin(null, 30, sec), false);
});
