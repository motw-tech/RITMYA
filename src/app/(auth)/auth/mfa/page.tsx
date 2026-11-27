import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { adminMfaStatus, getAuthUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeNext } from "@/lib/safe-next";
import { CARD } from "../../card";
import { signOut } from "../../actions";
import { MfaFlow } from "./MfaFlow";

export const metadata: Metadata = { title: "Verificación en dos pasos", robots: { index: false, follow: false } };

/**
 * Verificación en dos pasos de los administradores: si ya la tienen, piden el código (sube la sesión a aal2);
 * si no (y es obligatoria con REQUIRE_ADMIN_MFA o la están activando), la configuran con una app de autenticación.
 * Con `nuevo=1` (Mi cuenta → «Añadir otro dispositivo», #358) dan de alta otro factor: primero se pide el código del
 * que ya tienen si la sesión aún no está en aal2.
 */
export default async function MfaPage({ searchParams }: { searchParams: Promise<{ next?: string; nuevo?: string }> }) {
  const { next: rawNext, nuevo } = await searchParams;
  const next = safeNext(rawNext, "/app/admin");
  const adding = nuevo === "1";
  const self = `/auth/mfa?${adding ? "nuevo=1&" : ""}next=${encodeURIComponent(next)}`;
  const user = await getAuthUser();
  if (!user) redirect(`/entrar?next=${encodeURIComponent(self)}`);
  const { data: p } = await createAdminClient().from("profiles").select("role, status").eq("id", user.id).maybeSingle();
  if (p?.role !== "admin" || p.status !== "active") redirect("/app");
  const factors = (user.factors ?? []).filter((f) => f.status === "verified" && f.factor_type === "totp");
  const verified = factors[0];
  // Alta de otro dispositivo: con la sesión ya en aal2 se va directo al QR; si no, primero el código del actual.
  const enrollAnother = adding && !!verified && (await adminMfaStatus()).current === "aal2";
  const mode = !verified || enrollAnother ? "enroll" : "challenge";
  return (
    <div className={CARD}>
      <div className="au-head text-center">
        <h1 className="au-title font-display text-2xl font-extrabold uppercase tracking-tight">Verificación en dos pasos</h1>
        <p className="mt-1 text-sm au-muted text-white/70">
          {enrollAnother
            ? "Añade otro dispositivo (un móvil nuevo o uno de reserva). El que ya tienes sigue funcionando hasta que lo quites en Mi cuenta."
            : verified
              ? "Escribe el código de 6 cifras de tu app de autenticación."
              : "Protege el acceso de administrador con una app de autenticación (Google Authenticator, 1Password, Authy…)."}
        </p>
      </div>
      <MfaFlow
        key={mode}
        mode={mode}
        factors={mode === "challenge" ? factors.map((f) => ({ id: f.id, label: f.friendly_name || "App de autenticación" })) : []}
        next={adding && !enrollAnother ? self : next}
        adding={enrollAnother}
      />
      <form action={signOut} className="mt-6 text-center">
        <button className="text-xs au-muted text-white/70 hover:text-white hover:underline">Cerrar sesión</button>
      </form>
    </div>
  );
}
