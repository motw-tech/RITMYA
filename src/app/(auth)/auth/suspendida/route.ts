import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { VIEW_AS_COOKIE } from "@/lib/view-as-cookie";

/** Motivo de la suspensión para mostrarlo en /app/suspendido después de cerrar la sesión. */
const SUSPENDED_COOKIE = "vz_suspended";

/**
 * Cuenta suspendida: cierra la sesión (un Server Component no puede borrar cookies, por eso es una ruta)
 * y lleva a /app/suspendido con el motivo. Solo cierra la sesión si el perfil está suspendido de verdad,
 * así que un enlace a esta ruta no sirve para echar a nadie.
 */
export async function GET(request: NextRequest) {
  const origin = new URL(request.url).origin;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/app/suspendido", origin), 303);
  const { data: p } = await createAdminClient().from("profiles").select("status, suspended_reason").eq("id", user.id).maybeSingle();
  if (p?.status !== "suspended") return NextResponse.redirect(new URL("/app", origin), 303);
  await supabase.auth.signOut({ scope: "local" });
  const res = NextResponse.redirect(new URL("/app/suspendido", origin), 303);
  res.cookies.delete(VIEW_AS_COOKIE);
  res.cookies.set(SUSPENDED_COOKIE, encodeURIComponent((p.suspended_reason ?? "").slice(0, 300)), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/app/suspendido", maxAge: 10 * 60 });
  return res;
}
