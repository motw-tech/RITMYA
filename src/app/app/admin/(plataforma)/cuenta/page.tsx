import Link from "next/link";
import { Card, PageTitle } from "@/components/app/ui";
import { PasswordChange } from "@/components/app/PasswordChange";
import { getAccountAuth, getAuthUser, requireRole } from "@/lib/auth";
import { SignOutEverywhere } from "@/components/app/SignOutEverywhere";
import { MfaRemoveButton } from "./MfaRemoveButton";

/** Cuenta del administrador: contraseña y verificación en dos pasos. */
export default async function AdminAccountPage() {
  const s = await requireRole("admin");
  const [access, user] = await Promise.all([getAccountAuth(s), getAuthUser()]);
  const factors = (user?.factors ?? []).filter((f) => f.status === "verified" && f.factor_type === "totp");
  const required = process.env.REQUIRE_ADMIN_MFA === "true";
  return (
    <>
      <PageTitle title="Mi cuenta y seguridad" intro={`Entras como ${access.email}.`} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Verificación en dos pasos">
          {factors.length ? (
            <div className="space-y-3 text-sm">
              <p>
                <span className="badge bg-ok/10 text-ok">Activada</span> Al entrar en el admin te pedimos el código de tu app de autenticación.
              </p>
              <ul className="space-y-2">
                {factors.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2">
                    <span>{f.friendly_name || "App de autenticación"}</span>
                    {(!required || factors.length > 1) && <MfaRemoveButton factorId={f.id} last={factors.length === 1} />}
                  </li>
                ))}
              </ul>
              {/* Para cambiar de móvil o tener uno de reserva: se añade el nuevo y luego se quita el viejo (#358). */}
              <Link href={`/auth/mfa?nuevo=1&next=${encodeURIComponent("/app/admin/cuenta")}`} className="btn-secondary">
                Añadir otro dispositivo
              </Link>
              {required && <p className="help">Es obligatoria para los administradores (REQUIRE_ADMIN_MFA): para cambiar de móvil, añade el nuevo y después quita el anterior.</p>}
            </div>
          ) : (
            <div className="space-y-3 text-sm">
              <p>
                <span className="badge bg-danger/10 text-danger">Desactivada</span> Tu cuenta da acceso al dinero de la plataforma: actívala para que una contraseña filtrada no baste para entrar.
              </p>
              <Link href="/auth/mfa?next=/app/admin/cuenta" className="btn-primary">
                Activar verificación en dos pasos
              </Link>
            </div>
          )}
        </Card>
        <Card title="Contraseña">
          <PasswordChange hasPassword={access.hasPassword} />
        </Card>
        <Card title="Sesiones">
          <div className="space-y-3 text-sm">
            <p className="text-muted">«Cerrar sesión» solo cierra la de este navegador. Si has entrado en un equipo que ya no usas o crees que alguien tiene tu sesión, ciérralas todas.</p>
            <SignOutEverywhere className="btn-secondary" />
          </div>
        </Card>
      </div>
    </>
  );
}
