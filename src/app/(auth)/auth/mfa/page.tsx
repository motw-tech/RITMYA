import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeNext } from "@/lib/safe-next";
import { CARD } from "../../card";
import { signOut } from "../../actions";
import { MfaFlow } from "./MfaFlow";

export const metadata: Metadata = { title: "Verificación en dos pasos", robots: { index: false, follow: false } };

/**
 * Verificación en dos pasos de los administradores: si ya la tienen, piden el código (sube la sesión a aal2);
 * si no (y es obligatoria con REQUIRE_ADMIN_MFA o la están activando), la configuran con una app de autenticación.
 */
export default async function MfaPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next: rawNext } = await searchParams;
  const next = safeNext(rawNext, "/app/admin");
  const user = await getAuthUser();
  if (!user) redirect(`/entrar?next=${encodeURIComponent(`/auth/mfa?next=${next}`)}`);
  const { data: p } = await createAdminClient().from("profiles").select("role, status").eq("id", user.id).maybeSingle();
  if (p?.role !== "admin" || p.status !== "active") redirect("/app");
  const verified = (user.factors ?? []).find((f) => f.status === "verified" && f.factor_type === "totp");
  return (
    <div className={CARD}>
      <div className="text-center">
        <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight">Verificación en dos pasos</h1>
        <p className="mt-1 text-sm text-white/70">{verified ? "Escribe el código de 6 cifras de tu app de autenticación." : "Protege el acceso de administrador con una app de autenticación (Google Authenticator, 1Password, Authy…)."}</p>
      </div>
      <MfaFlow mode={verified ? "challenge" : "enroll"} factorId={verified?.id} next={next} />
      <form action={signOut} className="mt-6 text-center">
        <button className="text-xs text-white/70 hover:text-white hover:underline">Cerrar sesión</button>
      </form>
    </div>
  );
}
