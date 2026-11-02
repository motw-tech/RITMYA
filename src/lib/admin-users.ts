import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { UserRole } from "@/lib/database.types";

const siteUrl = () => process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

/**
 * Crea un usuario desde el admin. Con `invite`, Supabase le envía un email para
 * fijar contraseña; sin él, la cuenta queda confirmada y la persona entrará
 * con "enlace por email" o recuperando contraseña.
 * El trigger handle_new_user crea profile + creators/artists según el rol.
 */
export async function createUserAsAdmin(opts: { email: string; fullName: string; role: Exclude<UserRole, "admin">; invite: boolean }) {
  const admin = createAdminClient();
  const email = opts.email.trim().toLowerCase();

  // ¿Existe ya?
  const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const existing = list?.users.find((u) => u.email?.toLowerCase() === email);
  if (existing) return { userId: existing.id, existed: true };

  if (opts.invite) {
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
      data: { full_name: opts.fullName, role: opts.role },
      redirectTo: `${siteUrl()}/auth/callback?next=/app`,
    });
    if (error || !data.user) throw new Error(error?.message || "No se pudo invitar");
    return { userId: data.user.id, existed: false };
  }

  const { data, error } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { full_name: opts.fullName, role: opts.role },
  });
  if (error || !data.user) throw new Error(error?.message || "No se pudo crear el usuario");
  return { userId: data.user.id, existed: false };
}

/** Espera a que el trigger haya creado el perfil (suele ser inmediato). */
export async function ensureProfile(userId: string, role: Exclude<UserRole, "admin">, fullName: string) {
  const admin = createAdminClient();
  for (let i = 0; i < 5; i++) {
    const { data } = await admin.from("profiles").select("id").eq("id", userId).maybeSingle();
    if (data) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  await admin.from("profiles").upsert({ id: userId, role, full_name: fullName });
  if (role === "creator") await admin.from("creators").upsert({ user_id: userId, display_name: fullName }, { onConflict: "user_id", ignoreDuplicates: true });
  if (role === "artist") await admin.from("artists").upsert({ user_id: userId, artist_name: fullName }, { onConflict: "user_id", ignoreDuplicates: true });
}

/**
 * Enlace de acceso de un solo uso para que un artista/sello entre sin contraseña
 * (para enviárselo por WhatsApp o email desde ventas). Si la cuenta aún no se ha
 * confirmado usa el enlace de invitación; si ya existe, un enlace mágico.
 */
export async function accessLinkFor(email: string, next = "/app"): Promise<string> {
  const admin = createAdminClient();
  const redirectTo = `${siteUrl()}/auth/callback?next=${encodeURIComponent(next)}`;
  const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const user = list?.users.find((u) => u.email?.toLowerCase() === email.trim().toLowerCase());
  const type = user && !user.email_confirmed_at ? "invite" : "magiclink";
  const { data, error } = await admin.auth.admin.generateLink({ type, email: email.trim().toLowerCase(), options: { redirectTo } });
  if (error || !data.properties?.action_link) throw new Error(error?.message || "No se pudo generar el enlace");
  return data.properties.action_link;
}
