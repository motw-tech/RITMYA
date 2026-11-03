"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { homeFor } from "@/lib/auth";
import { applyReferral } from "@/lib/referrals";
import { passwordOk } from "@/lib/password";

export interface AuthState {
  error?: string;
  info?: string;
}

const siteUrl = () => process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

const signUpSchema = z.object({
  full_name: z.string().trim().min(2, "Dinos tu nombre").max(120),
  email: z.string().trim().email("Email no válido"),
  password: z.string().min(8, "Mínimo 8 caracteres").refine(passwordOk, { message: "La contraseña necesita mínimo 8 caracteres, una mayúscula, un número y un símbolo." }),
  consent: z.string().optional(),
  ref: z.string().trim().max(20).optional(),
});

export async function signUp(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = signUpSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Revisa los campos" };
  const d = parsed.data;
  if (!d.consent) return { error: "Tienes que aceptar los términos y la política de privacidad." };

  // El registro público es solo para creadores; artistas y sellos entran por invitación del admin.
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: d.email,
    password: d.password,
    options: {
      data: { full_name: d.full_name, role: "creator", ref: d.ref || undefined, has_password: true },
      emailRedirectTo: `${siteUrl()}/auth/callback`,
    },
  });
  if (error) return { error: translate(error.message) };
  if (data.user && d.ref) await applyReferral(data.user.id, d.ref);

  // Si la confirmación por email está desactivada en Supabase, ya hay sesión.
  if (data.session) redirect(homeFor("creator"));
  redirect(`/auth/confirmar?email=${encodeURIComponent(d.email)}`);
}

const signInSchema = z.object({
  email: z.string().trim().email("Email no válido"),
  password: z.string().min(1, "Escribe tu contraseña"),
  next: z.string().optional(),
});

export async function signIn(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = signInSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Revisa los campos" };
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email: d.email, password: d.password });
  if (error) return { error: translate(error.message) };
  redirect(d.next && d.next.startsWith("/app") ? d.next : "/app");
}

export async function sendMagicLink(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const email = z.string().trim().email().safeParse(formData.get("email"));
  if (!email.success) return { error: "Email no válido" };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: email.data,
    options: { emailRedirectTo: `${siteUrl()}/auth/callback`, shouldCreateUser: false },
  });
  if (error) return { error: translate(error.message) };
  return { info: "Te hemos enviado un enlace para entrar. Revisa tu correo." };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}

function translate(msg: string): string {
  const m = msg.toLowerCase();
  if (m.includes("invalid login credentials")) return "Email o contraseña incorrectos.";
  if (m.includes("already registered")) return "Ya existe una cuenta con ese email. Entra con tu contraseña.";
  if (m.includes("email not confirmed")) return "Confirma tu email antes de entrar. Revisa tu correo.";
  if (m.includes("rate limit")) return "Demasiados intentos. Espera un minuto.";
  if (m.includes("signups not allowed")) return "No se puede entrar con ese email.";
  return msg;
}
