"use server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireSession } from "@/lib/auth";
import { passwordError, passwordOk } from "@/lib/password";

export interface PwResult {
  ok: boolean;
  error?: string;
}

/**
 * Cambia la contraseña. Si la cuenta ya tenía una (user_metadata.has_password), exige la actual.
 * Si no (alta por el admin, Google, enlace de acceso), permite crearla y marca has_password.
 */
export async function changePasswordSecure(input: { current?: string; next: string; confirm: string }): Promise<PwResult> {
  const s = await requireSession();
  if (s.viewingAs) return { ok: false, error: "Estás en modo vista." };
  const p = z.object({ current: z.string().max(200).optional(), next: z.string().max(200), confirm: z.string().max(200) }).safeParse(input);
  if (!p.success) return { ok: false, error: "Datos no válidos." };
  if (p.data.next !== p.data.confirm) return { ok: false, error: "Las dos contraseñas nuevas no coinciden." };
  if (!passwordOk(p.data.next)) return { ok: false, error: `La contraseña nueva necesita: ${passwordError(p.data.next)}.` };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Sesión caducada." };
  const hasPassword = user.user_metadata?.has_password === true;
  if (hasPassword) {
    if (!p.data.current) return { ok: false, error: "Escribe tu contraseña actual." };
    if (p.data.current === p.data.next) return { ok: false, error: "La nueva tiene que ser distinta de la actual." };
    // Verificamos la actual con un cliente aparte para no tocar la sesión.
    const { createClient: createBare } = await import("@supabase/supabase-js");
    const bare = createBare(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error: e1 } = await bare.auth.signInWithPassword({ email: user.email!, password: p.data.current });
    if (e1) return { ok: false, error: "La contraseña actual no es correcta." };
  }
  const { error } = await supabase.auth.updateUser({ password: p.data.next, data: { has_password: true } });
  if (error) return { ok: false, error: error.message };
  const admin = createAdminClient();
  await admin.from("activity_log").insert({ actor_id: user.id, action: "auth.password_changed", object_type: "profile", object_id: user.id, details: null });
  return { ok: true };
}

export async function hasPasswordSet(): Promise<boolean> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user?.user_metadata?.has_password === true;
}
