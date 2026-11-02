import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { applyReferral } from "@/lib/referrals";

/** Destino de los enlaces de confirmación y magic link de Supabase. */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as "magiclink" | "signup" | "recovery" | "email" | null;
  const next = searchParams.get("next") || "/app";
  const rol = searchParams.get("rol");
  const ref = searchParams.get("ref");

  const supabase = await createClient();
  if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      if (data.user && rol === "creator") await applyRoleToNewUser(data.user.id, data.user.created_at, rol);
      if (data.user && ref && Date.now() - new Date(data.user.created_at).getTime() < 2 * 60 * 1000) await applyReferral(data.user.id, ref);
      if (data.user && !ref) await applyReferral(data.user.id, (data.user.user_metadata?.ref as string | undefined) ?? null);
      return NextResponse.redirect(`${origin}${next}`);
    }
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (!error) return NextResponse.redirect(`${origin}${next}`);
  }
  return NextResponse.redirect(`${origin}/entrar?error=enlace`);
}

/**
 * Las cuentas creadas con Google, etc. no traen el rol en los metadatos (el trigger las crea como "creator").
 * Si la cuenta es nueva (menos de 2 minutos) y el usuario eligió "artista" en el registro, la convertimos.
 */
async function applyRoleToNewUser(userId: string, createdAt: string, rol: "creator" | "artist") {
  if (Date.now() - new Date(createdAt).getTime() > 2 * 60 * 1000) return; // cuenta existente: no tocar
  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role, full_name").eq("id", userId).maybeSingle();
  if (!profile || profile.role === rol || profile.role === "admin") return;
  await admin.from("profiles").update({ role: rol }).eq("id", userId);
  if (rol === "artist") {
    await admin.from("creators").delete().eq("user_id", userId);
    await admin.from("artists").upsert({ user_id: userId, artist_name: profile.full_name ?? "Artista" }, { onConflict: "user_id", ignoreDuplicates: true });
  } else {
    await admin.from("artists").delete().eq("user_id", userId);
    await admin.from("creators").upsert({ user_id: userId, display_name: profile.full_name ?? "Creador" }, { onConflict: "user_id", ignoreDuplicates: true });
  }
}
