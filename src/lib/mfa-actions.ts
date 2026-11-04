"use server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthUser, requireRole } from "@/lib/auth";
import { authErrorEs } from "@/lib/auth-errors";
import { hitLimit, LIMITS, RATE_LIMITED } from "@/lib/rate-limit";
import { safeNext } from "@/lib/safe-next";

/**
 * Verificación en dos pasos (TOTP con Supabase MFA) para administradores.
 * Activarla: Supabase → Authentication → Multi-Factor → TOTP (enroll y verify). En local: supabase/config.toml.
 */

interface MfaResult {
  ok: boolean;
  error?: string;
  factorId?: string;
  qr?: string;
  secret?: string;
  redirect?: string;
}

/** Admin de verdad (sin mirar el modo vista ni el nivel de verificación, que es justo lo que se está resolviendo). */
async function adminUser() {
  const user = await getAuthUser();
  if (!user) return null;
  const { data: p } = await createAdminClient().from("profiles").select("role, status").eq("id", user.id).maybeSingle();
  return p?.role === "admin" && p.status === "active" ? user : null;
}

/** Empieza el alta: crea un factor TOTP sin verificar y devuelve el QR y la clave para la app de autenticación. */
export async function mfaStartEnroll(): Promise<MfaResult> {
  const user = await adminUser();
  if (!user) return { ok: false, error: "Solo para administradores." };
  const verified = (user.factors ?? []).some((f) => f.status === "verified");
  // Con un factor ya verificado, añadir otro exige haber pasado por él (aal2).
  if (verified) await requireRole("admin");
  const supabase = await createClient();
  // Los intentos a medias se borran para no acumular factores sin verificar.
  for (const f of user.factors ?? []) if (f.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `Añadido el ${new Date().toLocaleString("es-ES", { timeZone: "Europe/Madrid", dateStyle: "short", timeStyle: "medium" })}`, issuer: "Viralizamos" });
  if (error || !data) return { ok: false, error: authErrorEs(error) };
  return { ok: true, factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}

/** Comprueba el código de 6 cifras: completa el alta o sube la sesión a aal2. */
export async function mfaVerify(input: { factorId: string; code: string; next?: string }): Promise<MfaResult> {
  const user = await adminUser();
  if (!user) return { ok: false, error: "Solo para administradores." };
  const p = z.object({ factorId: z.string().uuid(), code: z.string().trim().regex(/^\d{6}$/, "Escribe las 6 cifras del código."), next: z.string().max(512).optional() }).safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Código no válido." };
  if (!(await hitLimit(`mfa:user:${user.id}`, LIMITS.mfaUser))) return { ok: false, error: RATE_LIMITED };
  const factor = (user.factors ?? []).find((f) => f.id === p.data.factorId);
  if (!factor) return { ok: false, error: authErrorEs({ code: "mfa_factor_not_found" }) };
  const supabase = await createClient();
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: p.data.factorId, code: p.data.code });
  if (error) return { ok: false, error: authErrorEs(error) };
  const enrolled = factor.status !== "verified";
  await createAdminClient().from("activity_log").insert({ actor_id: user.id, action: enrolled ? "auth.mfa_enrolled" : "auth.mfa_verified", object_type: "profile", object_id: user.id, details: { factor: p.data.factorId } });
  return { ok: true, redirect: safeNext(p.data.next, "/app/admin") };
}

/**
 * Quita un dispositivo de la verificación en dos pasos (exige estar en aal2). Con REQUIRE_ADMIN_MFA=true solo si
 * queda otro verificado (#358): así se puede cambiar de móvil añadiendo antes el nuevo.
 */
export async function mfaUnenroll(input: { factorId: string }): Promise<MfaResult> {
  const s = await requireRole("admin");
  const p = z.object({ factorId: z.string().uuid() }).safeParse(input);
  if (!p.success) return { ok: false, error: "Datos no válidos." };
  const user = await getAuthUser();
  const verified = (user?.factors ?? []).filter((f) => f.status === "verified" && f.factor_type === "totp");
  if (!verified.some((f) => f.id === p.data.factorId)) return { ok: false, error: authErrorEs({ code: "mfa_factor_not_found" }) };
  if (process.env.REQUIRE_ADMIN_MFA === "true" && verified.length < 2) return { ok: false, error: "La verificación en dos pasos es obligatoria para administradores. Añade otro dispositivo antes de quitar este." };
  const supabase = await createClient();
  const { error } = await supabase.auth.mfa.unenroll({ factorId: p.data.factorId });
  if (error) return { ok: false, error: authErrorEs(error) };
  await createAdminClient().from("activity_log").insert({ actor_id: s.userId, action: "auth.mfa_removed", object_type: "profile", object_id: s.userId, details: { factor: p.data.factorId } });
  return { ok: true };
}
