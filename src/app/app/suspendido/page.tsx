import { requireSession } from "@/lib/auth";
import { signOut } from "@/app/(auth)/actions";

export default async function SuspendidoPage() {
  const s = await requireSession();
  return (
    <div className="mx-auto max-w-md px-4 py-20">
      <div className="card">
        <h1 className="text-2xl font-bold">Cuenta suspendida</h1>
        <p className="mt-2 text-sm text-muted">{s.profile.suspended_reason || "Tu cuenta está suspendida. Escríbenos a hola@viralizamos.es si crees que es un error."}</p>
        <form action={signOut} className="mt-6">
          <button className="btn-secondary">Cerrar sesión</button>
        </form>
      </div>
    </div>
  );
}
