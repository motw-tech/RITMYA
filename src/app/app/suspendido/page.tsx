import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getAuthUser, getSession } from "@/lib/auth";

/**
 * Cuenta suspendida. Se ve sin sesión: /auth/suspendida la cierra antes de traer aquí y deja el motivo
 * en una cookie de un solo uso. Si alguien llega con la sesión abierta, se le manda a cerrarla.
 */
export default async function SuspendidoPage() {
  const [user, s] = await Promise.all([getAuthUser(), getSession()]);
  if (user && s && !s.viewingAs) redirect(s.profile.status === "suspended" ? "/auth/suspendida" : "/app");
  if (s?.viewingAs) redirect("/app");
  const store = await cookies();
  const raw = store.get("vz_suspended")?.value;
  let reason = "";
  try {
    reason = raw ? decodeURIComponent(raw).slice(0, 300) : "";
  } catch {
    reason = "";
  }
  return (
    <div className="mx-auto max-w-md px-4 py-20">
      <div className="card">
        <h1 className="text-2xl font-bold">Cuenta suspendida</h1>
        <p className="mt-2 text-sm text-muted">{reason || "Tu cuenta está suspendida. Escríbenos a hola@viralizamos.es si crees que es un error."}</p>
        {reason && <p className="mt-3 text-sm text-muted">Si crees que es un error, escríbenos a hola@viralizamos.es.</p>}
        <p className="mt-6 text-xs text-muted">Hemos cerrado tu sesión en este dispositivo.</p>
      </div>
    </div>
  );
}
